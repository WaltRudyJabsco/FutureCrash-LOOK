"""Studio discovery, authenticated delivery, and fresh-install coverage."""
import json
import subprocess
import sys
from pathlib import Path
from unittest.mock import Mock

from core import maintenance,mixer_web
import mixer

ROOT=Path(__file__).resolve().parents[1]


def test_studio_assets_are_installed_and_allowed_on_both_hosts():
    for name in ('mercury-studio-core.js','mercury-studio-worklet.js','mercury-studio.js','mercury-mix-session.js','mercury-mix-effects.js'):
        assert name in mixer_web.ASSETS
        assert mixer_web.asset(name)
        for host in ('signal-window','albert'):
            assert maintenance.allowed('.local/share/'+host+'/'+name)
            assert name in (ROOT/host/'install.sh').read_text()


def test_launcher_studio_views_use_local_authenticated_host(monkeypatch,capsys):
    monkeypatch.setattr(mixer,'origin',lambda name=None:'http://127.0.0.1:7331')
    opener=Mock();monkeypatch.setattr(mixer.webbrowser,'open',opener)
    assert mixer.main(['--view','tape','--url'])==0
    assert capsys.readouterr().out.strip()=='http://127.0.0.1:7331/mix#tape'
    opener.assert_not_called()
    assert mixer.main(['--view','drums'])==0
    opener.assert_called_once_with('http://127.0.0.1:7331/mix#drums')


def test_studio_commands_help_does_not_start_audio_or_services():
    for name in ('studio','drums'):
        result=subprocess.run([sys.executable,str(ROOT/'look/lk'),'help',name],capture_output=True,text=True,timeout=5)
        assert result.returncode==0,result.stderr
        assert 'COMMAND FORMS' in result.stdout
        assert name in result.stdout
        assert '--host' in result.stdout


def test_generated_discovery_and_host_browser_shortcuts_cover_studio():
    forms=json.loads((ROOT/'look/docs/command_forms.json').read_text())
    assert {'lk studio','lk drums'} <= {row[0] for row in forms}
    for host,path in [('signal-window','app.js'),('albert','index.html')]:
        source=(ROOT/host/path).read_text()
        assert 'FabricBrowserViews.openMix(' in source
    html=(ROOT/'signal-window/mercury-mix.html').read_text()
    assert 'data-studio-tab="tape"' in html and 'data-studio-tab="drums"' in html
