import os, sys, tempfile, types, json
from pathlib import Path
sys.modules['decky']=types.SimpleNamespace(DECKY_USER_HOME='/unused')
import main as m
original_fetch=m.fetch
with tempfile.TemporaryDirectory() as td:
    m.LIB=Path(td)/'library'
    m.MOVIES=Path(td)/'movies'
    def fake(url,limit,write):
        if url.endswith('/all'):
            write(json.dumps({'posts':[dict(title='Movie '+str(i),video='/movie/'+str(i),likes=i) for i in range(8)]}).encode())
        else:
            write(bytes.fromhex('1a45dfa3')+b'webm mock')
    m.fetch=fake
    def call(a,k='',s='Boot',q='',p=0):
        return m.run(a,k,s,q,p)
    a,b=call('refresh')['items'][:2]
    assert len(call('browse',p=1)['items'])==2 and call('browse',q='movie 7')['total']==1
    for item in (a,b): call('download',item['id'])
    for s in m.SLOTS:
        for item in (a,b):
            assert call('apply',item['id'],s)['active'][s]==item['id']
        try: call('delete',b['id'])
        except ValueError: pass
        else: raise AssertionError
        call('reset','',s)
        path=m.MOVIES/m.SLOTS[s]
        path.write_bytes(b'original')
        for action in ('apply','reset'):
            try: call(action,a['id'],s)
            except ValueError: pass
            else: raise AssertionError
            assert path.read_bytes()==b'original'
    call('delete',a['id'])
    for url in ('file:///etc/passwd','https://steamdeckrepo.com.example.com','http://steamdeckrepo.com'):
        try: m.checked(url)
        except ValueError: pass
        else: raise AssertionError
    m.fetch=lambda url,limit,write:write(b'bad data')
    try: call('download',a['id'])
    except ValueError: pass
    else: raise AssertionError
    assert not m.movie(a['id']).exists()
    print('Offline tests passed')
    existing=m.MOVIES/'custom.webm'
    existing.write_bytes(b'local')
    local=next(x for x in call('library')['items'] if not x['managed'])
    (m.MOVIES/'steam_os_startup.webm').unlink()
    call('apply',local['id'])
    assert (m.MOVIES/'steam_os_startup.webm').samefile(existing)
    call('reset')
    assert existing.read_bytes()==b'local'
    post=dict(title='Violet',content='Twilight',thumbnail='/img.jpg',video='/v.webm',user=dict(steam_name='Someone'),downloads=801,likes=20,type='suspend_video')
    m.fetch=lambda url,limit,write:write(json.dumps(dict(posts=[post])).encode())
    row=m.run('refresh',query='someone',kind='Suspend',order='Downloads')['items'][0]
    assert row['description']=='Twilight' and row['thumb']==m.BASE+'img.jpg' and row['downloads']==801
    assert not m.run('browse',kind='Boot')['items']
    print('Local switching and metadata tests passed')

import asyncio
async def integration():
    plugin=m.Plugin()
    await plugin._main()
    for action in ('library','browse'):
        result=await plugin.request(action,'','','',0,'All','Likes')
        assert result.get('items'),result
    print('Decky request handler tests passed')

with tempfile.TemporaryDirectory() as td:
    m.LIB=Path(td)/'library'
    m.MOVIES=Path(td)/'movies'
    m.MOVIES.mkdir()
    (m.MOVIES/'test.webm').write_bytes(b'test')
    loop=asyncio.new_event_loop()
    loop.run_until_complete(integration())
    loop.close()

from unittest.mock import patch
with tempfile.TemporaryDirectory() as td:
    m.LIB=Path(td)/'library'
    m.MOVIES=Path(td)/'movies'
    m.MOVIES.mkdir()
    assert m.run('timing')['full']
    assert not m.run('toggle','off')['full']
    assert not m.run('timing')['full']
    assert m.run('toggle','on')['full']
print('Timing preference passed')
m.fetch=original_fetch
ctx=m.ssl.create_default_context(cafile=m.CA)
assert ctx.check_hostname and ctx.verify_mode==m.ssl.CERT_REQUIRED and ctx.cert_store_stats()['x509_ca']>0
with patch.object(m,'verified_fetch',side_effect=m.URLError(m.ssl.SSLCertVerificationError('test'))):
    with patch.object(m,'native',return_value=b'body200') as c:
        data=bytearray()
        m.fetch(m.BASE,20,data.extend)
        assert data==b'body' and '--cacert' in c.call_args.args[0]
    with patch.object(m,'native',return_value=b'redirect301'):
        try: m.fetch(m.BASE,20,data.extend)
        except ValueError: pass
        else: raise AssertionError
print('TLS context and fallback checks passed')

with tempfile.TemporaryDirectory() as td:
    m.LIB=Path(td)/'library'
    m.MOVIES=Path(td)/'movies'
    m.MOVIES.mkdir()
    original=m.MOVIES/'wide.webm'
    m.native(['/usr/bin/ffmpeg','-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=480x240:duration=0.25',
             '-c:v','libvpx','-threads','2',str(original)])
    before=original.read_bytes()
    item=m.run('library')['items'][0]['id']
    boot=m.MOVIES/m.SLOTS['Boot']
    m.run('apply',item,'Boot')
    m.run('scale','fill','Suspend')
    m.run('scale','stretch','Throbber')
    m.run('toggle','off')
    frames=[]
    for mode in ('fit','fill','stretch','zoom'):
        result=m.run('scale',mode,'Boot')
        assert result['active']['Boot']==item
        assert result['scales']=={'Boot':mode,'Suspend':'fill','Throbber':'stretch'}
        assert result['full']==False
        assert m.native(['/usr/bin/ffprobe','-v','error','-show_entries','stream=width,height',
                         '-of','csv=p=0',str(boot)]).strip()==b'1280,800'
        frames.append(boot.read_bytes())
    assert len(set(frames))==4
    m.run('scale','default','Boot')
    assert original.samefile(boot) and original.read_bytes()==before
    assert not list(m.LIB.glob('startup-*.webm'))
    m.run('reset','','Boot')
    assert not boot.exists()
    print('Scaling, cleanup, per-slot and original preservation tests passed')
