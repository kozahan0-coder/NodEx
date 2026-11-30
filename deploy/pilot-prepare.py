#!/usr/bin/env python3
"""Prepare an invite-only pilot, offline. Never provisions cloud resources or starts services."""
import argparse
import getpass
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
import unittest
import sys

DOMAIN = re.compile(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", re.ASCII)
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}", re.ASCII)
SECRET = re.compile(r"[A-Za-z0-9_-]{32,128}", re.ASCII)

def domain_name(value):
    if not DOMAIN.fullmatch(value) or value.endswith((".invalid", ".test", ".example", ".localhost", ".local", ".internal")):
        raise ValueError("A real DNS hostname is required.")
    return value

def config(domain, email, turn_url, turn_secret):
    domain_name(domain)
    if not EMAIL.fullmatch(email):
        raise ValueError("Invalid operator ACME email.")
    match = re.fullmatch(r"(turns?):([a-z0-9.-]+):([0-9]{1,5})\?transport=(udp|tcp)", turn_url)
    if not match:
        raise ValueError("One explicit TURN endpoint is required.")
    domain_name(match[2])
    if not 1 <= int(match[3]) <= 65535 or (match[1] == "turns" and match[4] != "tcp"):
        raise ValueError("Invalid TURN transport or port.")
    if not SECRET.fullmatch(turn_secret):
        raise ValueError("Use a random TURN secret of at least 32 safe characters.")
    return {
        "APP_DOMAIN":domain, "HTTPS_PORT":"443", "ACME_EMAIL":email,
        "PUBLIC_LIVEKIT_URL":f"wss://{domain}/livekit",
        "LIVEKIT_API_KEY":"KZ"+secrets.token_hex(12),
        "LIVEKIT_API_SECRET":secrets.token_hex(32),
        "INSTANCE_ACCESS_CODE":"KZV5-"+secrets.token_hex(24),
        "MAX_DEVICES":"32","MAX_GROUPS":"8","MAX_PARTICIPANTS":"8",
        "MAX_GROUP_MEMBERS":"8","MAX_ROOMS_PER_GROUP":"8",
        "MAX_EVENT_BYTES":"524288","MAX_ROOM_EVENTS":"5000",
        "LIVEKIT_TOKEN_TTL_SECONDS":"900","TRUST_PROXY_HOPS":"1",
        "LOG_LEVEL":"warn","AUDIT_RETENTION_HOURS":"24",
        "MEDIA_TRANSPORT_POLICY":"relay-only",
        "TURN_URLS":turn_url,"TURN_SHARED_SECRET":turn_secret,
        "TURN_CREDENTIAL_TTL_SECONDS":"900",
        "DUCKDNS_SUBDOMAIN":"","DUCKDNS_TOKEN":""
    }

def prepare(source, values):
    source=source.resolve(strict=True)
    if not all((source/f).is_file() for f in ("setup.sh","Dockerfile","docker-compose.yml","livekit.yaml","scripts/env.sh")):
        raise ValueError("Not a KozzyChat server source tree.")
    # Fresh pilot only. Existing operator config, keys and DB must never be overwritten.
    for name in (".env","runtime","backups","data"):
        p=source/name
        if p.exists() or p.is_symlink():
            raise ValueError("Existing pilot state detected; use a fresh source tree.")
    fd=os.open(source/".env",os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,"w",encoding="ascii") as f:
        f.write("".join(f"{k}={v}\n" for k,v in values.items()))
        f.flush()
        os.fsync(f.fileno())
    # The stock setup script performs its own range/format checks and generates LiveKit YAML.
    # Suppress subprocess output; never expose configuration secrets in CI or support logs.
    result=subprocess.run(["sh","setup.sh"],cwd=source,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                          env={"PATH":os.environ["PATH"],"LC_ALL":"C"},check=False)
    if result.returncode:
        raise RuntimeError("Setup failed. Private files retained for operator review; no service started.")
    if (source/".env").stat().st_mode & 0o077 or (source/"runtime").stat().st_mode & 0o077:
        raise RuntimeError("Private configuration permissions failed.")
    return source

def run_tests(source):
    class PilotTests(unittest.TestCase):
        def values(self):
            return config("chat.ci-fixture.org","operator@ci-fixture.org","turns:relay.ci-fixture.org:5349?transport=tcp",secrets.token_hex(32))
        def test_preparation(self):
            with tempfile.TemporaryDirectory() as d:
                p=Path(d)/"fresh";p.mkdir()
                for f in ("setup.sh","Dockerfile","docker-compose.yml","livekit.yaml"):
                    shutil.copyfile(source/f,p/f)
                (p/"scripts").mkdir()
                shutil.copyfile(source/"scripts/env.sh",p/"scripts/env.sh")
                values=self.values()
                prepare(p,values)
                before=(p/".env").read_bytes()
                self.assertEqual((p/".env").stat().st_mode & 0o777,0o600)
                self.assertEqual((p/"runtime").stat().st_mode & 0o777,0o700)
                self.assertIn("max_participants: 8",(p/"runtime/livekit.yaml").read_text())
                self.assertIn(b"MEDIA_TRANSPORT_POLICY=relay-only",before)
                self.assertIn(b"HTTPS_PORT=443",before)
                self.assertNotIn(b"CHANGE_ME",before)
                with self.assertRaises(ValueError): prepare(p,self.values())
                self.assertEqual((p/".env").read_bytes(),before)
        def test_rejects_invalid_inputs(self):
            secret=secrets.token_hex(32)
            for d,e,t,s in [
                ("chat.example.invalid","a@b.org","turn:r.example.org:3478?transport=udp",secret),
                ("chat.example.org\nX=Y","a@b.org","turn:r.example.org:3478?transport=udp",secret),
                ("chat.example.org","bad","turn:r.example.org:3478?transport=udp",secret),
                ("chat.example.org","a@b.org","stun:r.example.org:3478?transport=udp",secret),
                ("chat.example.org","a@b.org","turns:r.example.org:5349?transport=udp",secret),
                ("chat.example.org","a@b.org","turn:r.example.org:99999?transport=udp",secret),
                ("chat.example.org","a@b.org","turn:r.example.org:3478?transport=udp","short")]:
                with self.assertRaises(ValueError): config(d,e,t,s)
        def test_independent_keys(self):
            a,b=self.values(),self.values()
            for k in ("LIVEKIT_API_KEY","LIVEKIT_API_SECRET","INSTANCE_ACCESS_CODE"):
                self.assertNotEqual(a[k],b[k])
        def test_refuse_existing_state(self):
            with tempfile.TemporaryDirectory() as d:
                p=Path(d);(p/"scripts").mkdir()
                for f in ("setup.sh","Dockerfile","docker-compose.yml","livekit.yaml","scripts/env.sh"):
                    shutil.copyfile(source/f,p/f)
                (p/"data").mkdir()
                with self.assertRaises(ValueError):prepare(p,self.values())
                self.assertFalse((p/".env").exists())
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(PilotTests))
    return 0 if result.wasSuccessful() else 1

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--source",type=Path,required=True)
    ap.add_argument("--self-test",action="store_true")
    ap.add_argument("--domain")
    ap.add_argument("--email")
    ap.add_argument("--turn-url")
    args=ap.parse_args()
    if args.self_test:
        return run_tests(args.source.resolve(strict=True))
    if not all((args.domain,args.email,args.turn_url)):
        ap.error("--domain, --email and --turn-url are required")
    if not sys.stdin.isatty():
        ap.error("Run interactively; TURN secret must be entered privately.")
    secret=getpass.getpass("External TURN shared secret (not logged): ")
    try:
        prepare(args.source,config(args.domain,args.email,args.turn_url,secret))
    except (OSError,ValueError,RuntimeError) as e:
        print(str(e),file=sys.stderr)
        return 1
    print("Private pilot configuration prepared. No services started, no cloud resources created.")
    print("External connectivity, TLS, TURN peer restriction, cost caps and MLS release gates must be reviewed before starting.")
    return 0

if __name__=="__main__":
    sys.exit(main())
