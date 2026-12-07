#!/usr/bin/env python3
"""After the new app is published: raise the minimum app version the database accepts saves from
(source/supabase/min-app-version.txt), so a phone still running an older copy is asked to reload before it saves.
Runs after the publish, never before, so a slow or failed publish cannot block anyone. Never lowers the value."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
import deploy_supabase as d

def main():
    if not d.TOKEN:
        print("::notice::SUPABASE_ACCESS_TOKEN is not set: minimum app version not raised.")
        return 0
    v = int(open(os.path.join(d.SB, "min-app-version.txt")).read().strip())
    d.query(f"""insert into public.app_meta (id, value) values ('min_app_version', {v})
                on conflict (id) do update set value = greatest(public.app_meta.value, excluded.value)""")
    print(f"Minimum app version: {v}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
