"""Read exact retired gzip member metadata; never execute archive commands."""
import gzip,hashlib,json,lzma,zlib
from functools import lru_cache
from pathlib import Path
import stat
def regular_private(path):
 path=Path(path).absolute()
 indexes=[i for i,part in enumerate(path.parts)if part=='artifacts']
 if not indexes or path.parts[indexes[-1]:indexes[-1]+2]!=('artifacts','private')or path.resolve()!=path or not stat.S_ISREG(path.lstat().st_mode):raise ValueError('preserved metadata must be an unaliased private regular file')
 return path
MAX_WIRE=8*1024**2
MAX_RAW=128*1024**2
@lru_cache(maxsize=128)
def decoded_wire(encoded,codec,level,sync,header,trailer,expected_bytes,expected_sha):
 d=lzma.LZMADecompressor(memlimit=128*1024**2);raw=d.decompress(encoded,max_length=MAX_RAW+1)
 if not d.eof or d.unused_data or len(raw)>MAX_RAW:raise ValueError('preserved gzip metadata exceeds bound')
 if codec=='wire':wire=raw
 elif codec=='zlib':
  if not 1<=level<=9 or not isinstance(sync,bool):raise ValueError('invalid gzip metadata codec')
  c=zlib.compressobj(level,zlib.DEFLATED,-15);body=c.compress(raw);body+=c.flush(zlib.Z_SYNC_FLUSH)if sync else b'';body+=c.flush();wire=bytes.fromhex(header)+body+bytes.fromhex(trailer)
 else:raise ValueError('unsupported preserved gzip metadata codec')
 if len(wire)!=expected_bytes or hashlib.sha256(wire).hexdigest()!=expected_sha:raise ValueError('preserved original gzip metadata differs')
 return wire
def read_bytes(path):
 path=Path(path).absolute()
 if path.exists():return path.read_bytes()
 ref=regular_private(str(path)+'.packed.json');r=json.loads(ref.read_bytes());o=r['original']
 if (r.get('kind')!='exact-private-native-carrier-result-v1' or r.get('originalPath')!=str(path) or r.get('independentFilesystemRestores')!=2 or not 0<o['bytes']<=MAX_WIRE):raise ValueError('invalid preserved gzip metadata reference')
 payload=regular_private(r['payload']);encoded=payload.read_bytes()
 if len(encoded)>MAX_WIRE or hashlib.sha256(encoded).hexdigest()!=r['payloadSha256']:raise ValueError('preserved gzip metadata payload differs')
 return decoded_wire(encoded,r['codec'],r.get('level'),r.get('sync'),r.get('header'),r.get('trailer'),o['bytes'],o['sha256'])
def read_json(path):
 raw=gzip.decompress(read_bytes(path))
 if len(raw)>MAX_RAW:raise ValueError('gzip member metadata exceeds bound')
 return json.loads(raw)
