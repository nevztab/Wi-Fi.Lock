Import("env")
import os

project_dir = env.subst("$PROJECT_DIR")
env_file = os.path.join(project_dir, ".env")
example_file = os.path.join(project_dir, ".env.example")

source_file = env_file if os.path.exists(env_file) else example_file
if not os.path.exists(env_file):
    print("[Wi-Fi.Lock] UYARI: '.env' bulunamadi, '.env.example' yer tutuculari kullaniliyor.")

string_keys = {"AP_SSID", "AP_PASSWORD"}
int_keys = {"PROXIMITY_RSSI_THRESHOLD"}

if os.path.exists(source_file):
    with open(source_file, "r", encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key in string_keys:
                env.Append(CPPDEFINES=[(key, env.StringifyMacro(val))])
            elif key in int_keys:
                env.Append(CPPDEFINES=[(key, int(val))])
