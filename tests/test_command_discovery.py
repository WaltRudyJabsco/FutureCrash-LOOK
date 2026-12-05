"""Discovery must follow capabilities without executing the tools it describes."""
import re
import subprocess
from pathlib import Path

from tools import command_reference as reference

ROOT=Path(__file__).resolve().parents[1]


def test_completion_covers_every_registered_root_and_future_commands():
    forms=reference.collect()[1]
    script=reference.completion_script(ROOT,forms)
    for command,*_ in forms:
        words=command.split()
        if len(words)>1 and words[0]=='lk' and re.fullmatch(r'[a-z][a-z0-9_-]*',words[1]):
            assert "'"+words[1]+':' in script
    future=reference.completion_script(ROOT,forms+[('lk future-tool inspect','[--explain]','system',"User's future tool")])
    result=run_completion(future,'future-tool',3)
    assert 'inspect' in result
    assert '--explain' in run_completion(future,'future-tool',4,'--')


def run_completion(script,name,current,prefix=''):
    # Stub only the shell presentation layer; exercise the real dispatch,
    # including specialized handlers that previously hid new actions.
    program=script+'\n_describe() { print -l -- "${top[@]}"; }\n_values() { print -l -- "$@"; }\n_files() { :; }\n_arguments() { :; }\n_message() { :; }\n'
    program+=f"words=(lk {name}); CURRENT={current}; PREFIX='{prefix}'; _lk\n"
    result=subprocess.run(['zsh','-f'],input=program,text=True,capture_output=True,timeout=5)
    assert result.returncode==0,result.stderr
    return result.stdout


def test_live_zsh_dispatch_includes_easter_egg_and_recent_features():
    script=(ROOT/'look/completions/_lk').read_text()
    assert 'lktl:' in run_completion(script,'',2)
    assert 'fortune-cookie' in run_completion(script,'print',3)
    assert 'gypsy' in run_completion(script,'lock',3)
    assert '--delay' in run_completion(script,'shot',3,'--')
    assert 'discover' in run_completion(script,'books',3)
    assert '--host' in run_completion(script,'mix',3,'--')


def test_help_has_actual_parser_options_but_omits_internal_camera_flags():
    _,forms,_,usage,_=reference.collect()
    pages=reference.command_help_pages(ROOT,forms,usage)
    assert '--start-index' in pages['books']
    assert '--hours' in pages['theater']
    assert '--serve' not in pages['photo']
    assert '--announce' not in pages['photo']
    assert 'CRT collapse' in pages['lktl']
    assert 'MIDI' in pages['mix'] and 'loaded track' in pages['mix']


def test_generation_is_stable_and_includes_completion_in_drift_check():
    outputs=reference.outputs()
    assert ROOT/'look/completions/_lk' in outputs
    for path,content in outputs.items():
        assert path.read_text()==content,path
