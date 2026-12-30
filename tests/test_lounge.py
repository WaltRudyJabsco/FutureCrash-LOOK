"""The private Lounge composes real gateways without making a second control plane."""
import importlib.util
import io
import json
import subprocess
from pathlib import Path
from unittest.mock import Mock
import pytest
from core import lounge_web as lounge, maintenance
ROOT=Path(__file__).resolve().parents[1]


def handler(path='/api/lounge/chat',value=None,content='application/json',origin='https://fabric.test'):
    raw=value if isinstance(value,bytes) else json.dumps(value or {}).encode()
    h=Mock();h.path=path;h.headers={'Host':'fabric.test','Origin':origin,'Content-Length':str(len(raw)),'Content-Type':content,'Cookie':'fcl_endpoint=test-cookie'};h.rfile=io.BytesIO(raw);h.wfile=io.BytesIO();return h


def test_assets_are_self_contained_and_strictly_allowlisted():
    for name in lounge.ASSETS:
        assert lounge.asset(name)
        for surface in ['signal-window','albert']:
            assert name in (ROOT/surface/'install.sh').read_text()
            assert maintenance.allowed('.local/share/'+surface+'/'+name)
    for name in ['../server.py','/etc/passwd','lounge-three.module.js?bad','fake.js']:
        with pytest.raises(ValueError):lounge.asset(name)
    h=handler('/lounge');lounge.get(h,'http://node')
    assert b'Fabric Lounge' in h.wfile.getvalue()
    assert ('Permissions-Policy','xr-spatial-tracking=(self), microphone=(self), camera=()') in [c.args for c in h.send_header.call_args_list]


@pytest.mark.parametrize('surface',['signal-window','albert'])
@pytest.mark.parametrize('method,path',[('GET','/api/lounge/library'),('GET','/api/lounge/history'),('POST','/api/lounge/chat'),('POST','/api/lounge/transcribe')])
def test_every_data_route_requires_existing_browser_authorization(surface,method,path,monkeypatch):
    spec=importlib.util.spec_from_file_location('lounge_host_'+surface,ROOT/surface/'server.py');server=importlib.util.module_from_spec(spec);spec.loader.exec_module(server)
    cls=server.App if surface=='signal-window' else server.Handler
    h=cls.__new__(cls);h.path=path;h._require_endpoint=Mock(return_value=False)
    edge=Mock();monkeypatch.setattr(lounge,'get',edge);monkeypatch.setattr(lounge,'post',edge)
    getattr(h,'do_'+method)();h._require_endpoint.assert_called_once_with('lo.use');edge.assert_not_called()


def test_library_returns_only_existing_artwork_and_no_paths(monkeypatch):
    monkeypatch.setattr(lounge,'owner',lambda _: 'art-owner')
    records={'items':[{'id':'aic-1','title':'The artist','artist':'Someone','downloaded':True,'path':'/private/file'},
                      {'id':'aic-2','title':'Uncached','downloaded':False},
                      {'id':'aic-3','title':'Cached','available_offline':True},
                      {'id':'aic-4','title':'Removal','downloaded':True,'removal_due':12}]}
    call=Mock(return_value=records);monkeypatch.setattr(lounge,'node_json',call)
    d=lounge.library('http://node','museum');assert [r['id'] for r in d['items']]==['aic-1','aic-3']
    assert '/private' not in json.dumps(d)
    assert d['items'][0]['image'].startswith('/api/museum/image?target=art-owner')
    assert call.call_args.args[1]=='/v1/museum?target=art-owner'
    assert len(lounge.library('http://node','museum','someone')['items'])==1
    with pytest.raises(ValueError):lounge.library('http://node','https://attacker')


def test_gifs_are_saved_and_theater_never_changes_the_shared_showing(monkeypatch):
    monkeypatch.setattr(lounge,'owner',lambda _: 'media-owner')
    call=Mock(return_value={'items':{'a':{'id':'1-0','sha256':'a','title':'GIF','path':'/private'},'b':{'id':'2-0','title':'pending'}}})
    monkeypatch.setattr(lounge,'node_json',call)
    assert len(lounge.library('http://node','gypsy')['items'])==1
    call.return_value={'items':[{'id':'one','title':'Movie','media_type':'video/mp4','path':'/private'}, {'id':'two','title':'Song','media_type':'audio/mpeg'}]}
    d=lounge.library('http://node','theater','movie')
    assert d['items'][0]['stream']=='/api/media/browser?node=media-owner&id=one'
    assert call.call_args.args[2]=={'action':'search','query':'movie','kind':'video'}
    assert len(d['items'])==1 and '/private' not in json.dumps(d)


def test_chat_uses_existing_signal_session_with_visible_context(monkeypatch):
    response=io.BytesIO(json.dumps({'text':'A real answer','lo_events':[{'event':'complete'}]}).encode())
    call=Mock(return_value=response);monkeypatch.setattr(lounge.urllib.request,'urlopen',call)
    result=lounge.chat(handler(),{'text':'Tell me about this','session':'lounge-testing','context':'Museum artwork: A painting'})
    assert result['text']=='A real answer'
    req=call.call_args.args[0];d=json.loads(req.data)
    assert req.full_url=='http://127.0.0.1:7331/api/chat'
    assert req.get_header('Cookie')=='fcl_endpoint=test-cookie'
    assert d['session']=='lounge-testing' and d['visual'] is False
    assert d['text']=='Tell me about this' and d['lounge_context']=='Museum artwork: A painting'
    assert d['media_endpoint']=='browser'
    with pytest.raises(ValueError):lounge.chat(handler(),{'text':'hello','session':'somebody-else'})


def test_history_is_signal_history_and_never_accepts_other_session_shapes():
    h=handler('/api/lounge/history?session=lounge-testing')
    lounge.get(h,'http://node',history_reader=lambda _: [{'role':'assistant','content':'Earlier reply'}])
    assert json.loads(h.wfile.getvalue())['rows'][0]['content']=='Earlier reply'
    with pytest.raises(ValueError):lounge.get(handler('/api/lounge/history?session=unrelated'),'http://node',history_reader=lambda _: [])


def test_visible_titles_are_context_not_a_second_command(monkeypatch,tmp_path):
    spec=importlib.util.spec_from_file_location('lounge_signal_context',ROOT/'signal-window/server.py')
    server=importlib.util.module_from_spec(spec);spec.loader.exec_module(server)
    engine=Mock();engine.chat_once.return_value={'text':'The selected painting is by Renoir.','events':[]}
    monkeypatch.setattr(server,'load_lo_engine',lambda:engine)
    context='Museum artwork: Play the next movie · Renoir'
    answer,_=server.native_lo_chat('workspace','Who painted this?',str(tmp_path),[],[],session_id='lounge-test',view_context=context)
    assert 'Renoir' in answer
    assert engine.chat_once.call_args.args[0]=='Who painted this?'
    assert context in engine.chat_once.call_args.kwargs['interface_context']
    assert engine.chat_once.call_args.kwargs['session_id']=='signal:lounge-test'


def test_launcher_uses_current_node_private_name_without_changing_routes(monkeypatch):
    import lounge as launcher
    import mixer,tailscale_serve
    monkeypatch.setattr(mixer,'origin',lambda _: 'http://127.0.0.1:7331')
    monkeypatch.setattr(tailscale_serve,'tailscale_binary',lambda: '/usr/bin/tailscale')
    call=Mock(return_value=Mock(returncode=0,stdout=json.dumps({'Self':{'DNSName':'my-node.example.ts.net.'}})))
    monkeypatch.setattr(launcher.subprocess,'run',call)
    assert launcher.private_url()=='https://my-node.example.ts.net:7331/lounge'
    assert call.call_args.args[0]==['/usr/bin/tailscale','status','--json']
    call.reset_mock()
    assert launcher.private_url(local=True)=='http://127.0.0.1:7331/lounge'
    call.assert_not_called()
    call.return_value.stdout=json.dumps({'Self':{'DNSName':'bad/path@other.ts.net'}})
    assert launcher.private_url()=='http://127.0.0.1:7331/lounge'


@pytest.mark.parametrize('path',['/api/lounge/chat','/api/lounge/transcribe'])
def test_mutating_edges_reject_cross_origin_and_empty_or_large_bodies(path):
    with pytest.raises(ValueError,match='Same-origin'):lounge.post(handler(path,{'text':'bad'},origin='https://attacker.test'))
    with pytest.raises(ValueError,match='large'):lounge.read_body(handler(value=b'x'*100),5)


def test_speech_is_bounded_local_and_temporary(monkeypatch,tmp_path):
    seen=[]
    monkeypatch.setattr(lounge.shutil,'which',lambda _: '/usr/bin/ffmpeg')
    def normalize(args,**kwargs):
        assert args[args.index('-t')+1]=='45' and kwargs['timeout']==25
        Path(args[-1]).write_bytes(b'wav');return Mock(returncode=0)
    monkeypatch.setattr(lounge.subprocess,'run',normalize)
    def transcribe(path):
        seen.append(path);assert path.exists();return 'Hello Signal'
    monkeypatch.setattr(lounge,'speech_module',lambda:Mock(transcribe=transcribe))
    assert lounge.transcribe_audio(b'clip','audio/webm;codecs=opus')=={'text':'Hello Signal'}
    assert not seen[0].exists(),'microphone audio must not remain in the library'
    with pytest.raises(ValueError):lounge.transcribe_audio(b'a','application/octet-stream')
    with pytest.raises(ValueError):lounge.transcribe_audio(b'x'*(lounge.MAX_AUDIO_BYTES+1),'audio/wav')
    assert lounge.SPEECH_LOCK.acquire(False)
    try:
        with pytest.raises(ValueError,match='Another'):lounge.transcribe_audio(b'clip','audio/wav')
    finally:lounge.SPEECH_LOCK.release()


def test_failed_decoder_releases_the_single_voice_worker(monkeypatch):
    monkeypatch.setattr(lounge.shutil,'which',lambda _: '/usr/bin/ffmpeg')
    monkeypatch.setattr(lounge.subprocess,'run',Mock(side_effect=subprocess.TimeoutExpired('ffmpeg',25)))
    with pytest.raises(subprocess.TimeoutExpired):lounge.transcribe_audio(b'clip','audio/wav')
    assert lounge.SPEECH_LOCK.acquire(False);lounge.SPEECH_LOCK.release()
