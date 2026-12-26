from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root=Path(__file__).resolve().parent
target=Path.home()/'Downloads/ReelDeck-0.5.2.zip'
with ZipFile(target,'x',ZIP_DEFLATED) as z:
    for name in ['plugin.json','package.json','dist/index.js','main.py','README.md']:
        z.write(root/name,'ReelDeck/'+name)
with ZipFile(target) as z:
    assert z.testzip() is None
    print(target,target.stat().st_size,z.namelist())
