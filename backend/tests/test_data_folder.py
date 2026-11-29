import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
PROBE = "import json\nfrom app import main, project_library\nfrom app.agent import config\nprint(json.dumps([str(main.DATA), str(project_library.DATA), str(config.data_dir())]))"


def test_a_home_relative_data_folder_is_one_folder_for_everything(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    env = {**os.environ, "HOME": str(home), "USERPROFILE": str(home), "FORMSURFACE_DATA": "~/Textures"}
    done = subprocess.run([sys.executable, "-c", PROBE], cwd=tmp_path, env={**env, "PYTHONPATH": str(BACKEND)}, capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    main_data, library_data, prefs_data = json.loads(done.stdout.strip().splitlines()[-1])
    assert main_data == library_data == prefs_data == str(home / "Textures")
    assert not (tmp_path / "~").exists()
