import gzip,hashlib,json,lzma,os,sys,tempfile,unittest,zlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from retained_gzip_metadata import read_bytes,read_json,decoded_wire
class RetainedGzipMetadataTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory(dir=os.environ['QGROUP_STAGE_DIR']);self.root=Path(self.temp.name).resolve();self.path=self.root/'members.json.gz';self.raw=b'{"store":"private-original-store","segments":[{"object":"original-owner.gz"}]}';c=zlib.compressobj(9,zlib.DEFLATED,-15);body=c.compress(self.raw)+c.flush();self.header=bytes.fromhex('1f8b0800000000000203');self.trailer=(zlib.crc32(self.raw)&0xffffffff).to_bytes(4,'little')+len(self.raw).to_bytes(4,'little');self.wire=self.header+body+self.trailer;self.payload=self.root/'payload.xz';self.payload.write_bytes(lzma.compress(self.raw));self.reference=Path(str(self.path)+'.packed.json');self.record={'kind':'exact-private-native-carrier-result-v1','originalPath':str(self.path),'independentFilesystemRestores':2,'original':{'bytes':len(self.wire),'sha256':hashlib.sha256(self.wire).hexdigest()},'payload':str(self.payload),'payloadSha256':hashlib.sha256(self.payload.read_bytes()).hexdigest(),'codec':'zlib','level':9,'sync':False,'header':self.header.hex(),'trailer':self.trailer.hex()};self.save()
 def save(self):self.reference.write_text(json.dumps(self.record))
 def tearDown(self):decoded_wire.cache_clear();self.temp.cleanup()
 def test_preserves_complete_original_owner_list(self):
  self.assertEqual(read_bytes(self.path),self.wire);self.assertEqual(read_json(self.path),json.loads(self.raw));self.assertEqual(read_bytes(self.path),self.wire);self.assertEqual(decoded_wire.cache_info().hits,2)
 def test_changed_payload_rejected_after_cached_read(self):
  read_bytes(self.path);self.payload.write_bytes(b'changed');self.assertRaises(ValueError,read_bytes,self.path)
 def test_changed_original_digest_rejected(self):
  self.record['original']['sha256']='0'*64;self.save();self.assertRaises(ValueError,read_bytes,self.path)
 def test_unknown_codec_rejected(self):
  self.record['codec']='external-command';self.save();self.assertRaises(ValueError,read_bytes,self.path)
 def test_incomplete_container_rejected(self):
  self.payload.write_bytes(self.payload.read_bytes()[:-5]);self.record['payloadSha256']=hashlib.sha256(self.payload.read_bytes()).hexdigest();self.save();self.assertRaises(ValueError,read_bytes,self.path)
 def test_present_original_keeps_direct_reader_bytes(self):
  self.path.write_bytes(self.wire);self.assertEqual(read_bytes(self.path),self.wire)
if __name__=='__main__':unittest.main()
