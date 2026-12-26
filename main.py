import asyncio, hashlib, json, os, tempfile
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
import decky
import ssl, base64, functools, math, subprocess
from urllib.error import URLError
from urllib.request import HTTPSHandler

BASE = 'https://steamdeckrepo.com/'
ROOT = Path(decky.DECKY_USER_HOME)
LIB = ROOT / '.local/share/reeldeck'
MOVIES = ROOT / '.local/share/Steam/config/uioverrides/movies'
SLOTS = {'Boot':'steam_os_startup.webm','Suspend':'steam_os_suspend.webm',
         'Throbber':'steam_os_suspend_from_throbber.webm'}

def checked(url):
    p = urlsplit(url)
    if p.scheme != 'https' or p.port not in (443,None) or p.username or not (
            p.hostname == 'steamdeckrepo.com' or (p.hostname or '').endswith('.steamdeckrepo.com')):
        raise ValueError('Blocked external media host. Check the Repo URL.')
    return url

class Redirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        return super().redirect_request(req, fp, code, msg, headers, checked(url))

CA = '/etc/ssl/certs/ca-certificates.crt'

def native(args, timeout=6):
    env={'PATH':'/usr/bin:/bin','LANG':'C','HOME':str(ROOT)}
    return subprocess.run(args,capture_output=True,env=env,timeout=timeout,check=True).stdout

def fetch(url, limit, sink):
    # Use SteamOS trust roots even inside Decky's bundled Python.
    url = checked(url)
    try:
        return verified_fetch(url,limit,sink)
    except URLError as exc:
        if not isinstance(exc.reason,ssl.SSLCertVerificationError):
            raise
        # A second verified TLS implementation. Never follow unchecked redirects.
        try:
            raw = native(['/usr/bin/curl','-q','--fail','--silent','--show-error',
                          '--proto','=https','--cacert',CA,'--max-filesize',str(limit),
                          '--max-time','40','--write-out','%{http_code}',url],45)
        except subprocess.CalledProcessError as err:
            raise ValueError('SteamOS HTTPS failed: '+err.stderr.decode(errors='replace')[:125]) from err
        if raw[-3:]!=b'200' or len(raw)>limit+3:
            raise ValueError('Unexpected HTTPS response')
        sink(raw[:-3])

@functools.lru_cache(maxsize=128)
def inspect_movie(path,stamp,size):
    duration = 0
    try:
        duration = float(native(['/usr/bin/ffprobe','-v','error','-protocol_whitelist','file',
            '-f','matroska','-show_entries','format=duration','-of','csv=p=0',str(path)]))
        if not math.isfinite(duration) or duration<0:
            duration = 0
    except (OSError,ValueError,subprocess.SubprocessError):
        pass
    return round(duration,3)

def duration(path):
    stat=path.stat()
    return inspect_movie(path,stat.st_mtime_ns,stat.st_size)

@functools.lru_cache(maxsize=80)
def thumbnail(path,stamp,side_stamp):
    side=path.with_suffix('.jpg')
    try:
        if side_stamp and side.stat().st_size<=100000:
            raw=side.read_bytes()
            if raw.startswith(b'\xff\xd8'):
                return 'data:image/jpeg;base64,'+base64.b64encode(raw).decode()
        raw=native(['/usr/bin/ffmpeg','-nostdin','-v','error','-protocol_whitelist','file',
            '-ss',str(min(3,duration(path)*.35)),'-threads','2','-f','matroska','-i',str(path),
            '-frames:v','1','-vf','scale=240:150:force_original_aspect_ratio=decrease',
            '-c:v','mjpeg','-threads','1','-f','image2pipe','pipe:1'])
        if raw:
            return 'data:image/jpeg;base64,'+base64.b64encode(raw).decode()
    except (OSError,subprocess.SubprocessError):
        pass
    return ''

def timing(library,slots):
    times={}
    for s in ('Suspend','Throbber'):
        key=slots.get(s)
        if key in library:
            times[s]=duration(source(library,key))
    options=read('options.json')
    return dict(managedSlots=[s for s,k in slots.items() if k in library],times=times,full=options.get('full',True),scales=options.get('scales',{}))

def verified_fetch(url, limit, sink):
    req = Request(checked(url),headers={'User-Agent':'ReelDeck/0.5 Steam Deck'})
    with build_opener(Redirect(),HTTPSHandler(context=ssl.create_default_context(cafile=CA))).open(req, timeout=20) as r:
        expected = int(r.headers.get('Content-Length',0))
        if expected > limit:
            raise ValueError('Over download limit')
        total = 0
        while chunk := r.read(65536):
            total += len(chunk)
            if total > limit:
                raise ValueError('Over download limit')
            sink(chunk)
        if expected and total != expected:
            raise ValueError('Incomplete download')

def commit(path, writer):
    LIB.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=LIB,delete=False) as tmp:
        try:
            writer(tmp)
            tmp.flush()
            os.replace(tmp.name,path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)

def media(value):
    if not value or not isinstance(value,str):
        return ''
    try:
        return checked(urljoin(BASE,value))
    except ValueError:
        return ''

def catalog():
    data = bytearray()
    fetch(BASE+'api/posts/all', 24<<20, data.extend)
    rows = json.loads(data)
    if isinstance(rows,dict):
        rows = rows.get('posts',rows.get('data',[]))
    result = {}
    for post in rows:
        video = post.get('video')
        if not isinstance(video,str) or not video or not post.get('title'):
            continue
        url = urljoin(BASE,video)
        key = hashlib.sha256(url.encode()).hexdigest()[:20]
        result[key] = dict(id=key,title=str(post['title'])[:100],url=url,
                           kind='Suspend' if 'suspend' in str(post.get('type')) else 'Boot',
                           thumb=media(post.get('thumbnail')), preview=media(video),
                           author=str((post.get('user') or {}).get('steam_name') or 'Unknown')[:80],
                           description=str(post.get('content') or '')[:4000],
                           downloads=int(post.get('downloads') or 0),
                           date=str(post.get('created_at') or post.get('updated_at') or ''),
                           likes=int(post.get('likes') or 0))
    if not result:
        raise ValueError('No videos found in Repo response')
    return dict(sorted(result.items(),key=lambda pair:-pair[1]['likes']))

@functools.lru_cache(maxsize=1)
def cached_catalog(path,mtime,size):
    return json.loads(path.read_text())

def read(name):
    path = LIB/name
    if not path.exists():
        return {}
    if name=='repo.json':
        info=path.stat()
        return cached_catalog(path,info.st_mtime_ns,info.st_size)
    return json.loads(path.read_text())

def save(name, value):
    commit(LIB/name,lambda f:f.write(json.dumps(value).encode()))

def movie(key):
    if len(key)!=20 or any(c not in 'abcdef0123456789' for c in key):
        raise ValueError('Invalid movie ID')
    return LIB/(key+'.webm')

def local():
    library = {k:v for k,v in read('library.json').items() if movie(k).is_file()}
    for path in sorted(MOVIES.glob('*.webm')):
        if path.name in SLOTS.values() or path.is_symlink() or not path.is_file():
            continue
        key = 'local-' + hashlib.sha256(path.name.encode()).hexdigest()[:20]
        library[key] = dict(id=key,title=path.stem.replace('_',' '),path=path)
    return library

def source(library,key):
    return library[key].get('path') or movie(key)

MODES = ('default','fit','fill','stretch','zoom')
def rendered(key):
    return LIB / ('startup-'+key+'.webm')

def install_boot(src,key,mode):
    # The boot renderer can run before Decky. Prepare one 16:10 copy if necessary.
    if mode=='default':
        return src
    dimensions=native(['/usr/bin/ffprobe','-v','error','-protocol_whitelist','file',
        '-f','matroska','-select_streams','v:0','-show_entries','stream=width,height',
        '-of','csv=p=0',str(src)]).strip()
    if dimensions==b'1280,800' and mode!='zoom':
        return src
    filters={
        'stretch':'scale=1280:800',
        'fit':'scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2',
        'fill':'scale=1280:800:force_original_aspect_ratio=increase,crop=1280:800',
        'zoom':'scale=1536:960:force_original_aspect_ratio=increase,crop=1280:800'}
    LIB.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=LIB) as td:
        tmp=Path(td)/'startup.webm'
        try:
            native(['/usr/bin/ffmpeg','-nostdin','-v','error','-threads','2','-protocol_whitelist','file',
                '-f','matroska','-i',str(src),'-map','0:v:0','-map','0:a:0?',
                '-vf',filters[mode]+',setsar=1','-pix_fmt','yuv420p','-c:v','libvpx-vp9',
                '-deadline','realtime','-cpu-used','6','-threads','3','-b:v','0','-crf','27',
                '-c:a','copy',str(tmp)],timeout=120)
        except subprocess.SubprocessError as e:
            raise ValueError('Startup scaling failed. Try Steam default.') from e
        if not tmp.stat().st_size:
            raise ValueError('Empty scaled movie')
        os.replace(tmp,rendered(key))
    return rendered(key)

def active(library):
    state = {}
    for slot,name in SLOTS.items():
        path = MOVIES/name
        if not os.path.lexists(path):
            continue
        state[slot] = 'external'
        if path.is_file() and not path.is_symlink():
            for key in library:
                src = source(library,key)
                if slot=='Boot' and rendered(key).is_file() and path.samefile(rendered(key)):
                    state[slot]=key
                    break
                if src.is_file() and not src.is_symlink() and path.samefile(src):
                    state[slot] = key
                    break
    return state

def run(action,key='',slot='',query='',page=0,kind='All',order='Likes'):
    library = local()
    slots = active(library)
    options=read('options.json')
    if action=='toggle':
        save('options.json',dict(options,full=key=='on'))
    scaling=action=='scale'
    if scaling:
        if slot not in SLOTS or key not in MODES:
            raise ValueError('Unknown scaling option')
        options.setdefault('scales',{})[slot]=key
        if slot=='Boot' and slot in slots:
            action,key='apply',slots[slot]
    if action=='timing':
        return timing(library,slots)
    if action=='thumbnail':
        path=source(library,key)
        side=path.with_suffix('.jpg')
        stamp=side.stat().st_mtime_ns if not side.is_symlink() and side.is_file() else 0
        return dict(image=thumbnail(path,path.stat().st_mtime_ns,stamp),duration=duration(path))
    if action in ('browse','refresh','download'):
        rows = read('repo.json')
        if action=='refresh' or not rows or 'thumb' not in next(iter(rows.values())):
            rows = catalog()
            save('repo.json',rows)
        if action=='download':
            row = rows[key]
            def write(f):
                fetch(row['url'],64<<20,f.write)
                f.seek(0)
                header = f.read(4096)
                if not header.startswith(bytes.fromhex('1a45dfa3')) or b'webm' not in header:
                    raise ValueError('Not a WebM video')
            if key not in library:
                commit(movie(key),write)
                saved = read('library.json')
                saved[key] = row
                save('library.json',saved)
                library[key] = row
        matches = [v for v in rows.values()
                   if (kind=='All' or v['kind']==kind) and
                   query.casefold() in (v['title']+' '+v['author']).casefold()]
        field = {'Likes':'likes','Downloads':'downloads','Newest':'date'}[order]
        matches.sort(key=lambda v:v[field],reverse=True)
        start = max(0,int(page))*6
        return dict(items=[dict(v,saved=v['id'] in library) for v in matches[start:start+6]],total=len(matches))
    if action in ('apply','reset'):
        path = MOVIES/SLOTS[slot]
        if slots.get(slot)=='external':
            raise ValueError('Existing non-ReelDeck override protected')
        if action=='reset':
            if slot in slots:
                path.unlink()
        else:
            if key not in library or source(library,key).is_symlink():
                raise ValueError('Missing movie')
            MOVIES.mkdir(parents=True,exist_ok=True)
            src=source(library,key)
            if slot=='Boot':
                src=install_boot(src,key,options.get('scales',{}).get(slot,'default'))
            if slot in slots:
                if not path.samefile(src):
                    with tempfile.TemporaryDirectory(dir=MOVIES) as td:
                        tmp=Path(td)/'new'
                        os.link(src,tmp)
                        os.replace(tmp,path)
            else:
                os.link(src,path)
        if slot=='Boot' and slot in slots:
            old=rendered(slots[slot])
            if old.exists() and (not path.exists() or not path.samefile(old)):
                old.unlink()
    if scaling:
        save('options.json',options)
    if action=='delete':
        if key in slots.values():
            raise ValueError('Reset active slots before deleting')
        library = read('library.json')
        library.pop(key)
        movie(key).unlink(missing_ok=True)
        save('library.json',library)
    library = local()
    return dict(items=[dict(id=k,title=v['title'],managed='path' not in v,bytes=source(library,k).stat().st_size)
                       for k,v in library.items()],active=active(library),
                **timing(library,active(library)))

class Plugin:
    async def _main(self):
        self.lock = asyncio.Lock()

    async def request(self, action, key, slot, query, page, kind, order):
        try:
            args = (action,key,slot,query,page,kind,order)
            async with self.lock:
                task = asyncio.create_task(asyncio.to_thread(run,*args))
                while not task.done():
                    await asyncio.wait({task}, timeout=0.25)
                return task.result()
        except Exception as exc:
            return {'error':str(exc)[:155] or 'Request failed'}

    async def _unload(self):
        pass
