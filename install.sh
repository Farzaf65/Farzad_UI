#!/usr/bin/env bash
# Farzad Panel installer | OpenVPN + web panel + terminal menu
# Channel: @last_circle_king | Support: @AMIRREZAPINGX @FARZAD_KM12345
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run as root."; exit 1; }
[ -r /etc/os-release ] || { echo "Unknown OS."; exit 1; }
. /etc/os-release
case "$ID" in
  ubuntu|debian) FAMILY=deb ;;
  almalinux|rocky) FAMILY=rhel ;;
  *) echo "Unsupported OS: $ID (Ubuntu, Debian, AlmaLinux, Rocky)"; exit 1 ;;
esac
if [ "$FAMILY" = rhel ] && [ "${VERSION_ID%%.*}" -lt 9 ]; then echo "AlmaLinux/Rocky 9 or newer is required."; exit 1; fi
[ -c /dev/net/tun ] || { echo "TUN device is missing. Enable it in your VPS panel."; exit 1; }
echo "Detected: $PRETTY_NAME"

DIR=/etc/farzad
SRV=/etc/openvpn/server
MODE=new
[ "${1:-}" = "--update" ] && MODE=update
if [ "$MODE" = new ] && [ -f "$DIR/farzad.conf" ]; then echo "Farzad is already installed. Run: farzad"; exit 0; fi
if [ "$MODE" = update ] && [ ! -f "$DIR/farzad.conf" ]; then echo "Farzad is not installed."; exit 1; fi

packages() {
  echo "Installing packages..."
  if [ "$FAMILY" = deb ]; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq openvpn easy-rsa openssl curl zip iptables iproute2 python3 qrencode redsocks
    systemctl disable --now redsocks >/dev/null 2>&1 || true
  else
    dnf install -y -q epel-release
    dnf install -y -q openvpn easy-rsa openssl curl zip iptables iproute iproute-tc policycoreutils-python-utils python3 qrencode
  fi
}

ask() { local a; read -rp "$1 [$2]: " a; echo "${a:-$2}"; }
ask_port() { # label default proto(udp|tcp)
  local p f=-ltn; [ "$3" = udp ] && f=-lun
  while true; do
    p=$(ask "$1" "$2")
    if [[ $p =~ ^[0-9]{1,5}$ ]] && ((10#$p>=1 && 10#$p<=65535)) && [ -z "$(ss -H $f "sport = :$p")" ]; then echo "$p"; return; fi
    echo "Port is invalid or busy." >&2
  done
}

write_files() {
mkdir -p /usr/local/lib/farzad /usr/local/share/farzad/icons /etc/openvpn/farzad-ccd
chmod 755 /usr/local/share/farzad /usr/local/share/farzad/icons /etc/openvpn/farzad-ccd
cat > /usr/local/lib/farzad/core.py <<'FARZAD_EOF'
#!/usr/bin/env python3
"""Farzad Panel web UI. Channel @last_circle_king | Support @AMIRREZAPINGX @FARZAD_KM12345"""
import base64, glob, hashlib, hmac, html, io, json, os, re, secrets, shutil, socket, ssl, struct, tarfile
import subprocess, sys, threading, time, uuid, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

ROOT = os.environ.get('FARZAD_ROOT', '')
DIR = ROOT + '/etc/farzad'
PKI = DIR + '/easy-rsa/pki'
CCD = ROOT + '/etc/openvpn/farzad-ccd'
CRL = ROOT + '/etc/openvpn/farzad-crl.pem'
RUN = ROOT + '/run/openvpn-server'
ICONS = ROOT + '/usr/local/share/farzad/icons'
NAME_RE = re.compile(r'[A-Za-z0-9_-]{1,32}\Z')
ADDR_RE = re.compile(r'[A-Za-z0-9.-]{1,253}\Z')
UNITS = ['openvpn-server@farzad-udp', 'openvpn-server@farzad-tcp']
LOCK = threading.RLock()
SESSIONS, FAILS = {}, {}
CARD = '6037701579393833'
W_TON = 'UQBRuOUGyPqTPpg4GksFAvkcupMKqqYEnY2c0A4VNEC1mVoL'
W_TRX = 'TD2qqetwcFNFu1YGAFVR5QCdQxU1kE8y8z'
COINS = [('gram', 'Gram (TON)', 'شبکه TON', W_TON), ('usdt-trc20', 'USDT', 'شبکه TRC-20', W_TRX),
         ('trx', 'TRX', 'شبکه TRC-20', W_TRX), ('usdt-ton', 'USDT', 'شبکه TON (Jetton)', W_TON),
         ('not', 'NOT', 'شبکه TON (Jetton)', W_TON)]

def read(p, default=''):
    try:
        with open(p) as f: return f.read()
    except OSError: return default

def write(p, data, mode=0o600):
    tmp = p + '.tmp'
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode), 'w') as f: f.write(data)
    os.chmod(tmp, mode); os.replace(tmp, p)

def conf():
    return dict(l.split('=', 1) for l in read(DIR + '/farzad.conf').splitlines() if '=' in l)

def load(name): 
    try: return json.loads(read(DIR + '/' + name) or '{}')
    except ValueError: raise SystemExit('Broken file: ' + name)

def save(name, obj): write(DIR + '/' + name, json.dumps(obj, indent=1))

def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + '$' + hashlib.pbkdf2_hmac('sha256', pw.encode(), bytes.fromhex(salt), 300000).hex()

def check_pw(pw, stored):
    return hmac.compare_digest(hash_pw(pw, stored.split('$')[0]), stored)

def names():
    out = []
    for line in read(PKI + '/index.txt').splitlines():
        if line.startswith('V') and '/CN=' in line:
            n = line.split('/CN=', 1)[1]
            if n != 'server': out.append(n)
    return out

GB = 1024 ** 3
BACKUPS = ROOT + '/root/farzad-backups'

def usage():
    u = load('usage.json'); u.setdefault('users', {}); u.setdefault('days', {}); return u

def used(rec): return rec.get('total', 0), rec.get('today', 0) if rec.get('day') == time.strftime('%Y-%m-%d') else 0

def account():
    """Add the traffic of live sessions (status files) to the stored counters."""
    today = time.strftime('%Y-%m-%d')
    with LOCK:
        u = usage()
        for p in ('udp', 'tcp'):
            for line in read('%s/status-farzad-%s.log' % (RUN, p)).splitlines():
                f = re.split('[,\t]', line)
                if len(f) < 9 or f[0] != 'CLIENT_LIST' or not NAME_RE.match(f[1]): continue
                try: up, down, since = int(f[5]), int(f[6]), f[8]
                except ValueError: continue
                rec = u['users'].setdefault(f[1], {})
                if rec.get('day') != today: rec.update(day=today, today=0)
                key = p + ':' + since + ':' + f[2]
                sess = rec.setdefault('sess', {})
                old = sess.get(key, [0, 0])
                if not isinstance(old, list): old = [old, 0]
                d_up, d_down = max(0, up - old[0]), max(0, down - old[1])
                sess[key] = [up, down]; delta = d_up + d_down
                rec['up'] = rec.get('up', 0) + d_up; rec['down'] = rec.get('down', 0) + d_down; rec['last'] = int(time.time())
                while len(sess) > 20: sess.pop(next(iter(sess)))
                rec['total'] = rec.get('total', 0) + delta; rec['today'] += delta
                u['days'][today] = u['days'].get(today, 0) + delta
        for d in sorted(u['days'])[:-62]: del u['days'][d]
        save('usage.json', u)

def forget_usage(name):
    with LOCK:
        u = usage(); u['users'].pop(name, None); save('usage.json', u)

def gigs(value):
    try: g = float(value or 0)
    except ValueError: raise ValueError('حجم باید عدد باشد')
    if not 0 <= g <= 100000: raise ValueError('حجم نامعتبر است')
    return g

def size(b): return '%.2f GB' % (b / GB) if b >= GB else '%.1f MB' % (b / 1024 ** 2)

def totp(secret, at=None):
    h = hmac.new(base64.b32decode(secret), struct.pack('>Q', int(at or time.time()) // 30), hashlib.sha1).digest()
    o = h[-1] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 1000000)

def totp_ok(secret, code):
    now = time.time()
    return any(hmac.compare_digest(totp(secret, now + d).encode(), code.strip().encode()) for d in (-30, 0, 30))

def backup_bytes():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as tar:
        for path in [DIR, CRL, *glob.glob(ROOT + '/etc/openvpn/server/farzad-*')]:
            if os.path.exists(path): tar.add(path, arcname=path[len(ROOT):].lstrip('/'))
    return buf.getvalue()

def daily_backup():
    os.makedirs(BACKUPS, mode=0o700, exist_ok=True)
    path = BACKUPS + '/farzad-%s.tar.gz' % time.strftime('%Y%m%d')
    if not os.path.exists(path):
        with LOCK, open(os.open(path, os.O_WRONLY | os.O_CREAT, 0o600), 'wb') as f: f.write(backup_bytes())
    for extra in sorted(glob.glob(BACKUPS + '/farzad-*.tar.gz'))[:-7]: os.remove(extra)

def users():
    stats = usage()['users']
    meta = load('users.json')
    res = {}
    for n in names():
        m = meta.get(n, {})
        res[n] = {'proto': m.get('proto', 'both'), 'addr': m.get('addr', ''), 'expires': m.get('expires', 0),
                  'enabled': m.get('enabled', True), 'token': m.get('token', ''),
                  'total_gb': m.get('total_gb', 0), 'daily_gb': m.get('daily_gb', 0), 'speed': m.get('speed', 0), 'uuid': m.get('uuid', ''), 'id': m.get('id', 0), 'port': m.get('port', 0),
                  'created': m.get('created', 0), 'dlpass': m.get('dlpass', '')}
        r = stats.get(n, {}); res[n].update(down=r.get('down', 0), up=r.get('up', 0), last=r.get('last', 0))
        res[n]['total'], res[n]['today'] = used(stats.get(n, {}))
    return res

def set_user(n, **kw):
    with LOCK:
        meta = load('users.json')
        meta.setdefault(n, {}).update(kw)
        save('users.json', meta)

def over(u): return (u['total_gb'] and u['total'] >= u['total_gb'] * GB) or (u['daily_gb'] and u['today'] >= u['daily_gb'] * GB)

def active(u): return u['enabled'] and not over(u) and (not u['expires'] or u['expires'] > time.time())

def easyrsa(*args):
    env = dict(os.environ, EASYRSA_BATCH='1', EASYRSA_ALGO='ec', EASYRSA_CURVE='prime256v1',
               EASYRSA_CERT_EXPIRE='3650', EASYRSA_CRL_DAYS='3650')
    r = subprocess.run(['./easyrsa', *args], cwd=DIR + '/easy-rsa', env=env, capture_output=True, timeout=120)
    if r.returncode: raise ValueError('خطا در ساخت گواهی')

def seconds(amount, unit):
    try: a = int(amount or 0)
    except ValueError: raise ValueError('مدت باید عدد باشد')
    if not 0 <= a <= 1000000 or unit not in ('m', 'h', 'd'): raise ValueError('مدت نامعتبر است')
    return a * {'m': 60, 'h': 3600, 'd': 86400}[unit]

PORTS = range(1196, 2000)  # per-user ports, redirected to the shared OpenVPN port

def new_ids(meta, want=None):
    used_ports = {m.get('port') for m in meta.values()}
    uid = max([m.get('id', 0) for m in meta.values()] + [0]) + 1
    if want in (None, ''): return uid, next((p for p in PORTS if p not in used_ports), 0)
    if not str(want).isdigit() or (int(want) and int(want) not in PORTS): raise ValueError('پورت باید ۱۱۹۶ تا ۱۹۹۹ باشد (۰ = مشترک)')
    if int(want) and int(want) in used_ports: raise ValueError('این پورت استفاده شده')
    return uid, int(want)

def create_user(name, proto, addr, secs, total_gb=0, daily_gb=0, speed=0, port=None):
    if not NAME_RE.match(name) or name == 'server': raise ValueError('نام فقط حروف انگلیسی، عدد، _ و - (حداکثر ۳۲)')
    if proto not in ('udp', 'tcp', 'both'): raise ValueError('پروتکل نامعتبر')
    if addr and not ADDR_RE.match(addr): raise ValueError('آدرس نامعتبر')
    with LOCK:
        if name in names(): raise ValueError('این نام وجود دارد')
        uid, port = new_ids(load('users.json'), port)
        easyrsa('build-client-full', name, 'nopass'); forget_usage(name)
        set_user(name, id=uid, port=port, created=int(time.time()), dlpass=secrets.token_urlsafe(6), proto=proto, addr=addr, enabled=True, total_gb=total_gb, daily_gb=daily_gb, speed=speed, uuid=str(uuid.uuid4()), token=secrets.token_urlsafe(24),
                 expires=int(time.time() + secs) if secs else 0)

def delete_user(name):
    with LOCK:
        if name not in names(): raise ValueError('کاربر پیدا نشد')
        easyrsa('revoke', name); easyrsa('gen-crl')
        write(CRL, read(PKI + '/crl.pem'), 0o644)
        meta = load('users.json'); meta.pop(name, None); save('users.json', meta)
        forget_usage(name); kill(name)

def ovpn(name, proto):
    c = conf(); u = users()[name]
    crt = read(PKI + '/issued/%s.crt' % name)
    crt = crt[crt.find('-----BEGIN'):]
    lines = ['# Farzad | Channel: @last_circle_king', '# Support: @AMIRREZAPINGX @FARZAD_KM12345', 'client', 'dev tun',
             'proto ' + ('udp' if proto == 'udp' else 'tcp-client'),
             'remote %s %s' % (u['addr'] or c['ADDR'], u['port'] or c['UDP_PORT' if proto == 'udp' else 'TCP_PORT']),
             'resolv-retry infinite', 'nobind', 'persist-key', 'persist-tun', 'remote-cert-tls server',
             'verify-x509-name server name', 'cipher AES-256-GCM', 'auth SHA256', 'verb 3']
    if proto == 'udp': lines.append('explicit-exit-notify 1')
    for tag, body in (('ca', read(PKI + '/ca.crt')), ('cert', crt), ('key', read(PKI + '/private/%s.key' % name)),
                      ('tls-crypt', read(DIR + '/tc.key'))):
        lines += ['<%s>' % tag, body.strip(), '</%s>' % tag]
    return '\n'.join(lines) + '\n'

def protos(u): return ['udp', 'tcp'] if u['proto'] == 'both' else [u['proto']]

def kill(name):
    for p in ('udp', 'tcp'):
        try:
            with socket.socket(socket.AF_UNIX) as s:
                s.settimeout(3); s.connect('%s/farzad-%s.sock' % (RUN, p))
                s.recv(1024); s.sendall(('kill %s\nquit\n' % name).encode()); s.recv(1024)
        except OSError: pass

def online():
    found = {}
    for p in ('udp', 'tcp'):
        for line in read('%s/status-farzad-%s.log' % (RUN, p)).splitlines():
            f = re.split('[,\t]', line)
            if f[0] == 'CLIENT_LIST' and len(f) > 1: found[f[1]] = p.upper()
    return found

def enforce():
    """Block expired/disabled users through client-config-dir and drop live sessions."""
    with LOCK:
        os.makedirs(CCD, mode=0o755, exist_ok=True); os.chmod(CCD, 0o755)
        us, live = users(), online()
        for n, u in us.items():
            path = CCD + '/' + n
            if active(u):
                if os.path.exists(path): os.remove(path)
            else:
                if not os.path.exists(path): write(path, 'disable\n', 0o644)
                if n in live: kill(n)

def enforcer():
    while True:
        for job in (account, enforce, daily_backup):
            try: job()
            except (Exception, SystemExit) as e: print(job.__name__, e, file=sys.stderr)
        time.sleep(10)

def server_ips():
    ips = [conf().get('ADDR', '')]
    try:
        out = subprocess.run(['ip', '-4', '-o', 'addr', 'show', 'scope', 'global'], capture_output=True, text=True).stdout
        ips += [m for l in out.splitlines() if ' tun' not in l for m in re.findall(r'inet ([\d.]+)', l)]
    except OSError: pass
    ips += load('panel.json').get('extra_ips', [])
    return list(dict.fromkeys(i for i in ips if i))
FARZAD_EOF
cat > /usr/local/lib/farzad/ext.py <<'FARZAD_EOF'
"""Nodes, speed limit, VLESS Reality, SOCKS5 exit, health."""
import http.client, urllib.request
from urllib.parse import quote
from core import *

XRAY = ROOT + '/usr/local/etc/xray/config.json'
NETS = ['10.8.0.0/24', '10.9.0.0/24']

def sh(*cmd, **kw):
    try: return subprocess.run(list(cmd), capture_output=True, text=True, timeout=60, **kw)
    except (OSError, subprocess.TimeoutExpired) as e: return subprocess.CompletedProcess(cmd, 1, '', str(e))

def flag(cc): return ''.join(chr(127397 + ord(c)) for c in cc) if re.match(r'[A-Z]{2}\Z', cc or '') else '🌐'

def geo():
    pj = load('panel.json')
    if 'geo' not in pj and not os.environ.get('FARZAD_ROOT'):
        try:
            with urllib.request.urlopen('https://ipinfo.io/json', timeout=5) as r: d = json.load(r)
            with LOCK:
                pj = load('panel.json'); pj['geo'] = str(d.get('country', ''))[:2]; save('panel.json', pj)
        except (OSError, ValueError): pass
    return pj.get('geo', '')

# ---------- nodes ----------
def cert_fp():
    pem = read(DIR + '/panel.crt')
    pem = pem[pem.find('-----BEGIN'):pem.find('-----END CERTIFICATE-----') + 25]
    return hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest()

def node_link():
    with LOCK:
        pj = load('panel.json')
        if 'apikey' not in pj: pj['apikey'] = secrets.token_urlsafe(32); save('panel.json', pj)
    return 'farzad://%s:%s/%s/%s' % (conf()['ADDR'], conf().get('PANEL_PORT', 8080), pj['apikey'], cert_fp())

def nodes(): return load('nodes.json').get('nodes', [])

def add_node(name, link):
    m = re.match(r'farzad://([A-Za-z0-9.-]+):(\d{1,5})/([\w-]{20,})/([0-9a-f]{64})\Z', link.strip())
    if not NAME_RE.match(name) or not m: raise ValueError('نام یا لینک نود نامعتبر است')
    node = {'name': name, 'host': m[1], 'port': int(m[2]), 'key': m[3], 'fp': m[4]}
    node_call(node, {'op': 'info'})
    save('nodes.json', {'nodes': [n for n in nodes() if n['name'] != name] + [node]})

def get_node(name):
    for n in nodes():
        if n['name'] == name: return n
    raise ValueError('نود پیدا نشد')

def node_call(node, payload, timeout=10):
    def connect(ctx):
        c = http.client.HTTPSConnection(node['host'], node['port'], timeout=timeout, context=ctx); c.connect(); return c
    try:
        loose = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT); loose.check_hostname = False; loose.verify_mode = ssl.CERT_NONE
        c = connect(loose)
        if hashlib.sha256(c.sock.getpeercert(binary_form=True)).hexdigest() != node['fp']:
            c.close(); c = connect(ssl.create_default_context())  # renewed domain certificate
        c.request('POST', '/api', json.dumps(payload), {'Authorization': 'Bearer ' + node['key']})
        r = c.getresponse(); d = json.loads(r.read()); c.close()
    except (OSError, ValueError, http.client.HTTPException): raise ValueError('اتصال به نود %s برقرار نشد' % node['name'])
    if r.status != 200: raise ValueError(d.get('error', 'خطای نود'))
    return d

# ---------- speed limit ----------
SHAPED = {}
def shape():
    us = users()
    for p in ('udp', 'tcp'):
        dev, want = 'farzad-' + p, {}
        for line in read('%s/status-farzad-%s.log' % (RUN, p)).splitlines():
            f = re.split('[,\t]', line)
            if len(f) > 3 and f[0] == 'CLIENT_LIST' and us.get(f[1], {}).get('speed') and re.match(r'10\.[89]\.0\.\d+\Z', f[3]):
                want[f[3]] = us[f[1]]['speed']
        if SHAPED.get(dev, {}) == want: continue
        sh('tc', 'qdisc', 'del', 'dev', dev, 'root'); sh('tc', 'qdisc', 'del', 'dev', dev, 'ingress')
        ok = True
        if want:
            ok = sh('tc', 'qdisc', 'add', 'dev', dev, 'root', 'handle', '1:', 'htb').returncode == 0
            sh('tc', 'qdisc', 'add', 'dev', dev, 'handle', 'ffff:', 'ingress')
            for i, (ip, mbit) in enumerate(sorted(want.items()), 10):
                rate = '%dkbit' % max(64, int(mbit * 1000))
                sh('tc', 'class', 'add', 'dev', dev, 'parent', '1:', 'classid', '1:%d' % i, 'htb', 'rate', rate, 'ceil', rate)
                sh('tc', 'filter', 'add', 'dev', dev, 'protocol', 'ip', 'parent', '1:', 'u32', 'match', 'ip', 'dst', ip + '/32', 'flowid', '1:%d' % i)
                sh('tc', 'filter', 'add', 'dev', dev, 'parent', 'ffff:', 'protocol', 'ip', 'u32', 'match', 'ip', 'src', ip + '/32',
                   'police', 'rate', rate, 'burst', '64k', 'drop', 'flowid', ':1')
        if ok: SHAPED[dev] = want

# ---------- VLESS Reality ----------
def vless(): return load('vless.json')

def vless_link(name, u):
    v = vless()
    if not v or not u['uuid']: return ''
    return 'vless://%s@%s:%s?encryption=none&flow=xtls-rprx-vision&security=reality&sni=%s&fp=chrome&pbk=%s&sid=%s&type=tcp#%s' % (
        u['uuid'], u['addr'] or conf()['ADDR'], v['port'], v['sni'], v['pbk'], v['sid'], quote(name + ' @last_circle_king'))

def vless_sync():
    v = vless()
    if not v: return
    us = users()
    for n, u in us.items():
        if not u['uuid']:
            u['uuid'] = str(uuid.uuid4()); set_user(n, uuid=u['uuid'])
    cfg = {'log': {'loglevel': 'warning'}, 'outbounds': [{'protocol': 'freedom'}], 'inbounds': [{
        'port': int(v['port']), 'protocol': 'vless',
        'settings': {'decryption': 'none', 'clients': [{'id': u['uuid'], 'flow': 'xtls-rprx-vision', 'email': n} for n, u in us.items() if active(u)]},
        'streamSettings': {'network': 'tcp', 'security': 'reality', 'realitySettings': {
            'dest': v['sni'] + ':443', 'serverNames': [v['sni']], 'privateKey': v['key'], 'shortIds': [v['sid']]}}}]}
    text = json.dumps(cfg, indent=1)
    if read(XRAY) == text: return
    os.makedirs(os.path.dirname(XRAY), exist_ok=True)
    write(XRAY, text, 0o640)
    for group in ('nogroup', 'nobody'):
        try: shutil.chown(XRAY, group=group); break
        except (LookupError, OSError): pass
    sh('systemctl', 'restart', 'xray')

# ---------- proxies and own exit servers ----------
PROXY_RE = re.compile(r'(?:(socks5|socks4|http)://)?(?:([^:@/\s"\\;{}]{1,64}):([^@/\s"\\;{}]{1,64})@)?([A-Za-z0-9.-]+):(\d{1,5})\Z')

def parse_proxy(line, default='socks5'):
    m = PROXY_RE.match(line.strip())
    if not m or not 0 < int(m[5]) < 65536: raise ValueError('خط پروکسی نامعتبر است: ' + line[:60])
    return {'type': m[1] or default, 'user': m[2] or '', 'pass': m[3] or '', 'host': m[4], 'port': int(m[5])}

def proxy_works(p):
    scheme = {'socks5': 'socks5h', 'socks4': 'socks4a', 'http': 'http'}[p['type']]
    cmd = ['curl', '-s', '-o', '/dev/null', '--max-time', '8', '--proxy', '%s://%s:%s' % (scheme, p['host'], p['port'])]
    if p['user']: cmd += ['--proxy-user', '%s:%s' % (p['user'], p['pass'])]
    return sh(*cmd, 'https://api.ipify.org').returncode == 0

def apply_exit(p, on):
    """Point redsocks at proxy p (or switch redirection off)."""
    conf_text = ''
    if on and p:
        auth = '  login = "%s";\n  password = "%s";\n' % (p['user'], p['pass']) if p['user'] else ''
        kind = {'socks5': 'socks5', 'socks4': 'socks4', 'http': 'http-connect'}[p['type']]
        conf_text = ('base {\n  log_info = off;\n  daemon = on;\n  redirector = iptables;\n}\nredsocks {\n'
                     '  local_ip = 0.0.0.0;\n  local_port = 12345;\n  ip = %s;\n  port = %s;\n  type = %s;\n%s}\n' % (p['host'], p['port'], kind, auth))
    env = 'PROXY=%d\n' % bool(on)
    path = ROOT + '/etc/redsocks.conf'
    if read(DIR + '/proxy.env') == env and (not conf_text or read(path) == conf_text): return
    sh('systemctl', 'stop', 'farzad-nat')  # remove old rules before the setting changes
    write(DIR + '/proxy.env', env)
    if conf_text:
        os.makedirs(ROOT + '/etc', exist_ok=True); write(path, conf_text, 0o640)
        try: shutil.chown(path, group='redsocks')
        except (LookupError, OSError): pass
        sh('systemctl', 'restart', 'redsocks')
    elif not on: sh('systemctl', 'stop', 'redsocks')
    sh('systemctl', 'start', 'farzad-nat')

def set_proxy(f):
    on = f.get('on') == '1'
    default = f.get('type', 'socks5')
    if default not in ('socks5', 'socks4', 'http'): raise ValueError('نوع نامعتبر')
    items = [parse_proxy(l, default) for l in f.get('list', '').splitlines() if l.strip()][:100]
    minutes = f.get('minutes', '0') or '0'
    if not minutes.isdigit(): raise ValueError('دقیقه باید عدد باشد')
    if on and not items: raise ValueError('حداقل یک پروکسی وارد کنید')
    if on and not shutil.which('redsocks') and not ROOT: raise ValueError('redsocks نصب نیست (فقط Ubuntu و Debian)')
    save('proxy.json', {'on': on, 'type': default, 'list': items, 'text': f.get('list', '').strip(), 'minutes': int(minutes),
                        'direct': f.get('direct') == '1', 'current': 0, 'since': int(time.time())})
    apply_exit(items[0] if items else None, on)

def rotate():
    """Every 30 s: keep a healthy exit selected; change it on failure or after N minutes."""
    p = load('proxy.json')
    if not p.get('on') or not p.get('list'): return
    items, i = p['list'], p.get('current', 0) % len(p['list'])
    if p.get('minutes') and time.time() - p.get('since', 0) > p['minutes'] * 60: i = (i + 1) % len(items)
    for k in range(len(items)):
        j = (i + k) % len(items)
        if proxy_works(items[j]):
            if j != p.get('current'): p.update(current=j, since=int(time.time())); save('proxy.json', p)
            return apply_exit(items[j], True)
    apply_exit(items[i], not p.get('direct'))

def health():
    if os.path.exists(DIR + '/stopped') or ROOT: return
    for unit in UNITS:
        if sh('systemctl', 'is-active', unit).stdout.strip() != 'active': sh('systemctl', 'restart', unit)
FARZAD_EOF
cat > /usr/local/lib/farzad/panel.py <<'FARZAD_EOF'
#!/usr/bin/env python3
"""Farzad Panel web UI. Channel @last_circle_king | Support @AMIRREZAPINGX @FARZAD_KM12345"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote
import email.parser, email.policy
from ext import *

E = lambda s: html.escape(str(s), quote=True)
CSS = """:root{--bg:#0B1220;--fg:#E8EEF9;--card:#121B2E;--line:#233149;--mut:#9FB0CC;--soft:#173B42;--acc:#3DD6C3}
body.light{--bg:#F3F6FB;--fg:#14203A;--card:#FFF;--line:#D5DEEC;--mut:#50607F;--soft:#D8F3EF;--acc:#0B7D70}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px Vazirmatn,Tahoma,sans-serif}
.wrap{display:flex;flex-wrap:wrap;gap:12px;max-width:1100px;margin:auto;padding:12px}main{flex:999 1 340px;min-width:0}
nav{flex:1 1 170px;display:flex;flex-wrap:wrap;gap:6px;align-content:flex-start}nav a{flex:1 1 100px;padding:10px;border-radius:10px;color:var(--mut);text-decoration:none;text-align:center}nav a.on{background:var(--soft);color:var(--acc)}
.c{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;margin-bottom:10px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:10px}.tiles .c{margin:0}.tiles b{font-size:22px}
.bar{height:8px;border-radius:8px;background:var(--line);overflow:hidden;margin:4px 0 10px}.bar i{display:block;height:100%;background:var(--acc)}
input,select{width:100%;height:44px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--fg);padding:0 10px;margin:4px 0 10px;font:inherit}
button,.b{display:inline-block;min-height:40px;padding:8px 14px;border:0;border-radius:10px;background:var(--acc);color:var(--bg);font:inherit;font-weight:600;text-decoration:none;cursor:pointer;margin:2px}
.g{background:var(--soft);color:var(--acc)}.r{background:#7a2433;color:#fff}.m{color:var(--mut);font-size:12px}.warn{color:#e8a13a}
.row{display:flex;gap:8px;justify-content:space-between;align-items:center}.row>*{flex:1;min-width:0}
.mono{direction:ltr;text-align:left;font-family:monospace;font-size:12px;word-break:break-all;user-select:all}
summary{cursor:pointer;padding:8px 0;color:var(--acc)}svg.qr,.qr svg{width:220px;height:220px;background:#fff;border-radius:8px}
.tabs{display:flex;gap:6px}.tabs label{flex:1;text-align:center;padding:12px;border-radius:10px;border:1px solid var(--line);cursor:pointer}
.pane{display:none}#t1:checked~.tabs label[for=t1],#t2:checked~.tabs label[for=t2]{background:var(--acc);color:var(--bg)}
#t1:checked~#p1,#t2:checked~#p2{display:block}
.card{background:#CDB45C;color:#1E1B10;border-radius:16px;padding:18px;border-top:10px solid #D92B1F}
.card .n{direction:ltr;display:flex;justify-content:space-between;font:800 21px monospace;margin:30px 0}
img.coin{width:40px;height:40px;border-radius:50%;flex:none}"""
JS = """document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(b){navigator.clipboard.writeText(b.dataset.copy).then(function(){b.textContent='✓'})}});
document.addEventListener('submit',function(e){var m=e.target.dataset.confirm;if(m&&!confirm(m))e.preventDefault()});
var q=document.getElementById('q');if(q)q.addEventListener('input',function(){document.querySelectorAll('[data-u]').forEach(function(c){c.style.display=c.dataset.u.indexOf(q.value.toLowerCase())<0?'none':''})});
var L=document.getElementById('live');if(L){var P,H=[],C=[],sp=function(b){return b>1048576?(b/1048576).toFixed(1)+' MB/s':(b/1024).toFixed(0)+' KB/s'},$=function(i){return document.getElementById(i)},line=function(id,a,m){$(id).setAttribute('points',a.map(function(v,i){return (i*100/59).toFixed(1)+','+(39-38*v/m).toFixed(1)}).join(' '))};setInterval(function(){fetch(L.dataset.url,{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(d){$('cpu').textContent=d.cpu+'%';$('ram').textContent=d.ram+'% / '+d.swap+'%';C.push(d.cpu);if(C.length>60)C.shift();line('g2',C,100);if(P){var s=d.t-P.t,rx=(d.rx-P.rx)/s,tx=(d.tx-P.tx)/s;$('rx').textContent=sp(rx);$('tx').textContent=sp(tx);H.push(rx+tx);if(H.length>60)H.shift();var m=Math.max.apply(null,H)||1;line('g',H,m);$('peak').textContent=sp(m);var box=$('speeds');box.textContent='';Object.keys(d.users).forEach(function(n){var o=P.users[n];if(!o)return;var e=document.createElement('div');e.textContent=n+': ↓ '+sp((d.users[n][0]-o[0])/s)+'  ↑ '+sp((d.users[n][1]-o[1])/s);box.appendChild(e)})}P=d})},3000)}
var n=document.getElementById('node'),a=document.getElementById('addr');if(n&&a){var all=[].slice.call(a.options),f=function(){a.innerHTML='';all.filter(function(o){return o.dataset.n===n.value}).forEach(function(o){a.add(o)});a.selectedIndex=0};n.addEventListener('change',f);f()}"""
SIGN = '<p class="m" style="text-align:center">کانال <bdi dir="ltr">@last_circle_king</bdi><br>پشتیبان <a href="https://t.me/AMIRREZAPINGX" dir="ltr">@AMIRREZAPINGX</a> · <a href="https://t.me/FARZAD_KM12345" dir="ltr">@FARZAD_KM12345</a></p>'
MENU = [('', 'داشبورد'), ('network', 'مصرف شبکه'), ('usage', 'مصرف کاربران'), ('users', 'کاربران'), ('new', 'ساخت کاربر'), ('nodes', 'نودها'),
        ('backup', 'بکاپ'), ('advanced', 'پیشرفته'), ('settings', 'تنظیمات'), ('support', 'حمایت'), ('logout', 'خروج')]
EN = dict(l.split('=', 1) for l in """داشبورد=Dashboard
مصرف شبکه=Network usage
مصرف کاربران=User usage
کاربران آنلاین=Online users
کاربران=Users
ساخت کاربر=Create user
نودها=Nodes
بکاپ=Backup
پیشرفته=Advanced
تنظیمات=Settings
حمایت=Donate
خروج=Sign out
ورود=Sign in
نام کاربری=Username
رمز عبور=Password
کل کاربران=All users
مصرف امروز=Used today
نودهای فعال=Active nodes
وضعیت سرور=Server status
پردازنده=CPU
حافظه=Memory
دیسک=Disk
سرویس‌ها=Services
فعال=Active
خاموش=Off
آنلاین=Online
آفلاین=Offline
نامحدود=Unlimited
منقضی=Expired
غیرفعال=Disabled
پروتکل=Protocol
لوکیشن (نود)=Location (node)
مدت=Duration
واحد=Unit
روز=days
ساعت=hours
دقیقه=minutes
دانلود=Download
کپی=Copy
ذخیره=Save
حذف=Delete
ویرایش=Edit
جستجو=Search
افزودن زمان=Add time
کانال=Channel
پشتیبان=Support""".splitlines())

def page(title, body, nav=None, base='', prefs=('fa', 'dark')):
    bar = ''
    if nav is not None:
        bar = '<nav>' + ''.join('<a class="%s" href="%s/%s">%s</a>' % ('on' if k == nav else '', base, k, v) for k, v in MENU) + '</nav>'
    lang, theme = prefs
    out = ('<!doctype html><html lang="%s" dir="%s"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
           '<title>%s | Farzad</title><style>%s</style><body class="%s"><div class="wrap">%s<main><h2>%s</h2>%s%s</main></div><script>%s</script></html>'
           % (lang, 'ltr' if lang == 'en' else 'rtl', E(title), CSS, theme, bar, E(title), body, SIGN, JS))
    if lang == 'en':
        for k in sorted(EN, key=len, reverse=True): out = out.replace(k, EN[k])
    return out

def remaining(u):
    if not u['enabled']: return 'غیرفعال'
    if over(u): return 'حجم تمام شده'
    if not u['expires']: return 'نامحدود'
    s = int(u['expires'] - time.time())
    if s <= 0: return 'منقضی'
    return '%d روز %d ساعت %d دقیقه' % (s // 86400, s % 86400 // 3600, s % 3600 // 60)

def ending(u):
    return active(u) and ((u['expires'] and u['expires'] - time.time() < 3 * 86400) or (u['total_gb'] and u['total'] > .9 * u['total_gb'] * GB))

def qr(text):
    r = sh('qrencode', '-t', 'SVG', '-o', '-', input=text)
    return '<div class="qr">%s</div>' % r.stdout[r.stdout.find('<svg'):] if r.returncode == 0 else ''

def nic_bytes():
    nic = conf().get('NIC', '')
    for line in read('/proc/net/dev').splitlines():
        if line.strip().startswith(nic + ':'):
            f = line.split(':', 1)[1].split(); return int(f[0]), int(f[8])
    return 0, 0

def meters():
    mem = {l.split(':')[0]: int(l.split()[1]) for l in read('/proc/meminfo').splitlines()}
    disk = shutil.disk_usage('/')
    cpu = min(100, int(100 * float(read('/proc/loadavg', '0').split()[0]) / (os.cpu_count() or 1)))
    return [('پردازنده', cpu), ('حافظه', 100 - 100 * mem.get('MemAvailable', 0) // max(mem.get('MemTotal', 1), 1)), ('دیسک', 100 * disk.used // disk.total)]

def os_name():
    return dict(l.split('=', 1) for l in read('/etc/os-release').splitlines() if '=' in l).get('PRETTY_NAME', '?').strip('"')

def up(unit): return sh('systemctl', 'is-active', unit).stdout.strip() == 'active'

ALLOWED = re.compile(r'etc/(farzad/[\w./-]+|openvpn/farzad-crl\.pem|openvpn/server/farzad-[\w.-]+)\Z')

def safe(tar):
    return [m for m in tar.getmembers() if m.isfile() and ALLOWED.match(m.name) and '..' not in m.name]

def extract(tar):
    for m in safe(tar):
        path = ROOT + '/' + m.name; os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'wb') as out: out.write(tar.extractfile(m).read())
        os.chmod(path, 0o644 if m.name.endswith('farzad-crl.pem') else (0o700 if m.name.endswith('/easyrsa') else 0o600))

def merge(tar):
    """Add users from a backup of the same CA; existing names are skipped."""
    files = {m.name: tar.extractfile(m).read().decode('utf-8', 'replace') for m in safe(tar)}
    if files['etc/farzad/easy-rsa/pki/ca.crt'].strip() != read(PKI + '/ca.crt').strip():
        raise ValueError('گواهی این بکاپ با سرور فرق دارد؛ «بازیابی کامل» را انتخاب کنید')
    meta, theirs = load('users.json'), json.loads(files.get('etc/farzad/users.json', '{}'))
    have, lines = set(names()), []
    for line in files['etc/farzad/easy-rsa/pki/index.txt'].splitlines():
        if not line.startswith('V') or '/CN=' not in line: continue
        n = line.split('/CN=', 1)[1]
        key, crt = 'etc/farzad/easy-rsa/pki/private/%s.key' % n, 'etc/farzad/easy-rsa/pki/issued/%s.crt' % n
        if n == 'server' or n in have or not NAME_RE.match(n) or key not in files or crt not in files: continue
        write(PKI + '/private/%s.key' % n, files[key]); write(PKI + '/issued/%s.crt' % n, files[crt])
        m = theirs.get(n, {})
        uid, port = new_ids(meta)
        taken = {x.get('port') for x in meta.values()}
        m.update(id=uid, port=m['port'] if m.get('port') and m['port'] not in taken else port)
        meta[n] = m; lines.append(line)
    write(PKI + '/index.txt', read(PKI + '/index.txt') + ''.join(l + '\n' for l in lines))
    save('users.json', meta)

# ---------- operations shared by the forms and the node API ----------
def operate(f):
    op = f.get('act')
    if op == 'create':
        create_user(f.get('name', ''), f.get('proto', ''), f.get('addr', ''), seconds(f.get('amount'), f.get('unit', 'd')),
                    gigs(f.get('total_gb')), gigs(f.get('daily_gb')), gigs(f.get('speed')), f.get('port') or None)
    else:
        n = f.get('name', ''); us = users()
        if n not in us: raise ValueError('کاربر پیدا نشد')
        u = us[n]
        if op == 'delete': delete_user(n)
        elif op == 'toggle': set_user(n, enabled=not u['enabled'])
        elif op == 'add':
            secs = seconds(f.get('amount'), f.get('unit'))
            if not u['expires']: raise ValueError('این کاربر نامحدود است')
            set_user(n, expires=int(max(u['expires'], time.time()) + secs))
        elif op == 'unlimited': set_user(n, expires=0)
        elif op == 'newlink': set_user(n, token=secrets.token_urlsafe(24))
        elif op == 'newpass': set_user(n, dlpass=secrets.token_urlsafe(6))
        elif op == 'edit':
            if f.get('proto') not in ('udp', 'tcp', 'both') or (f.get('addr') and not ADDR_RE.match(f['addr'])): raise ValueError('مقدار نامعتبر')
            if f.get('port', '') != '' and f['port'] != str(u['port']):
                set_user(n, port=new_ids(load('users.json'), f['port'])[1])
            set_user(n, proto=f['proto'], addr=f.get('addr', ''), total_gb=gigs(f.get('total_gb')), daily_gb=gigs(f.get('daily_gb')), speed=gigs(f.get('speed')))
        elif op == 'reset':
            with LOCK:
                st = usage(); st['users'].get(n, {}).update(total=0, today=0); save('usage.json', st)
        else: raise ValueError('عملیات نامعتبر')
    enforce(); vless_sync()

def listing():
    us, live = users(), online()
    for n, u in us.items():
        u.update(live=live.get(n, ''), vless=vless_link(n, u), active=bool(active(u)), left=remaining(u), ending=bool(ending(u)))
    return us

def info():
    return {'os': os_name(), 'country': geo(), 'ips': server_ips(), 'online': len(online()), 'up': all(map(up, UNITS)),
            'addr': conf()['ADDR'], 'portal': int(conf().get('PORTAL_PORT', 8089))}

def api(f):
    op = f.get('op')
    if op == 'info': return info()
    if op == 'list': return {'users': listing()}
    if op == 'act': operate(f); return {}
    if op == 'ovpn':
        if f.get('name') not in users() or f.get('proto') not in ('udp', 'tcp'): raise ValueError('کاربر پیدا نشد')
        return {'text': ovpn(f['name'], f['proto'])}
    raise ValueError('عملیات نامعتبر')

def support_body():
    def icon(k):
        try:
            with open('%s/%s.png' % (ICONS, k), 'rb') as f:
                return '<img class="coin" alt="" src="data:image/png;base64,%s">' % base64.b64encode(f.read()).decode()
        except OSError: return ''
    coins = ''.join('<div class="c"><div class="row">%s<div><b dir="ltr">%s</b><div class="m">%s</div></div>'
                    '<button class="g" style="flex:none" data-copy="%s">کپی</button></div><div class="mono">%s</div></div>'
                    % (icon(k), n, net, a, a) for k, n, net, a in COINS)
    nums = ''.join('<span>%s</span>' % CARD[i:i + 4] for i in range(0, 16, 4))
    return ('<input type="radio" name="t" id="t1" checked hidden><input type="radio" name="t" id="t2" hidden>'
            '<div class="tabs c"><label for="t1">حمایت ریالی (تومان)</label><label for="t2">حمایت کریپتو (ارز دیجیتال)</label></div>'
            '<div class="pane" id="p1"><div class="card"><b>بانک کشاورزی</b><div class="n">%s</div><b>فرزاد کریم‌پور</b></div>'
            '<p><button data-copy="%s" style="width:100%%">کپی شماره کارت</button></p></div><div class="pane" id="p2">%s</div>' % (nums, CARD, coins))

UNIT_SELECT = '<select name="unit"><option value="d">روز</option><option value="h">ساعت</option><option value="m">دقیقه</option></select>'
def field(label, name, value='', extra=''): return '<label>%s<input name="%s" value="%s" %s></label>' % (label, name, E(value), extra)
def options(items, cur=''): return ''.join('<option value="%s"%s>%s</option>' % (E(v), ' selected' if v == cur else '', E(k)) for v, k in items)

class H(BaseHTTPRequestHandler):
    server_version = 'Farzad'; sys_version = ''; timeout = 30
    def log_message(self, *a): pass

    def send(self, code, body, ctype='text/html; charset=utf-8', extra=()):
        data = body.encode() if isinstance(body, str) else body
        self.send_response(code)
        for k, v in [('Content-Type', ctype), ('Content-Length', str(len(data))), ('Cache-Control', 'no-store'),
                     ('X-Frame-Options', 'DENY'), ('X-Content-Type-Options', 'nosniff'), ('Referrer-Policy', 'same-origin'), *extra]:
            self.send_header(k, v)
        self.end_headers(); self.wfile.write(data)

    def redirect(self, to, extra=()): self.send(303, '', extra=[('Location', to), *extra])
    def cookie(self, name):
        m = re.search(r'(?:^|;\s*)%s=([\w-]+)' % name, self.headers.get('Cookie', ''))
        return m.group(1) if m else ''
    def prefs(self): return ('en' if self.cookie('lang') == 'en' else 'fa', 'light' if self.cookie('theme') == 'light' else 'dark')
    def html(self, title, body, nav=None, base='', code=200): self.send(code, page(title, body, nav, base, self.prefs()))
    def file(self, data, name, ctype='application/octet-stream'):
        self.send(200, data, ctype, [('Content-Disposition', 'attachment; filename="%s"' % name)])

    def session(self):
        sid = self.cookie('fz'); s = SESSIONS.get(sid)
        return (sid, s) if s and s['until'] > time.time() else (None, None)

    def download(self, name, what, getter, proto):
        if what == 'zip' and proto == 'both':
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, 'w') as z:
                for p in ('udp', 'tcp'): z.writestr('%s-%s.ovpn' % (name, p), getter(p))
            return self.file(buf.getvalue(), name + '-both.zip', 'application/zip')
        if what in (['udp', 'tcp'] if proto == 'both' else [proto]):
            return self.file(getter(what), '%s-%s.ovpn' % (name, what), 'application/x-openvpn-profile')
        self.send(404, 'Not found')

    def dl_ok(self, u, form):
        ip, now = self.client_address[0], time.time()
        FAILS[ip] = [t for t in FAILS.get(ip, []) if now - t < 600]
        if len(FAILS[ip]) >= 5: return False
        if hmac.compare_digest(form.get('pw', '').encode(), u['dlpass'].encode()): return True
        FAILS[ip].append(now); return False

    def sub(self, parts, form=None):
        for n, u in users().items():
            if u['token'] and hmac.compare_digest(u['token'].encode(), parts[0].encode()):
                if len(parts) > 1:
                    if not active(u): return self.send(403, 'Expired')
                    if u['dlpass'] and not self.dl_ok(u, form or {}): return self.send(403, 'Wrong or missing download password')
                    return self.download(n, parts[1], lambda p: ovpn(n, p), u['proto'])
                when = lambda t: time.strftime('%Y-%m-%d %H:%M', time.localtime(t)) if t else '—'
                c = conf()
                rows = [('وضعیت', ('آنلاین' if n in online() else 'آفلاین')), ('زمان باقی‌مانده', remaining(u)), ('تاریخ ساخت', when(u['created'])),
                        ('تاریخ انقضا', when(u['expires'])), ('آخرین اتصال', when(u['last'])), ('پروتکل', u['proto'].upper()),
                        ('سرور', u['addr'] or c['ADDR']), ('پورت', u['port'] or '%s / %s' % (c['UDP_PORT'], c['TCP_PORT'])),
                        ('حداکثر سرعت', '%g Mbps' % u['speed'] if u['speed'] else 'آزاد'), ('دانلود', size(u['down'])), ('آپلود', size(u['up'])),
                        ('مجموع', size(u['total']) + (' / %g GB' % u['total_gb'] if u['total_gb'] else '')),
                        ('امروز', size(u['today']) + (' / %g GB' % u['daily_gb'] if u['daily_gb'] else ''))]
                body = '<div class="c"><b dir="ltr">%s</b>' % E(n) + ''.join(
                    '<div class="row"><span class="m">%s</span><bdi>%s</bdi></div>' % (k, E(v)) for k, v in rows)
                if active(u):
                    if u['dlpass']:
                        kinds = ['udp', 'tcp', 'zip'] if u['proto'] == 'both' else [u['proto']]
                        body += '<form method="post"><label>رمز دانلود<input type="password" name="pw" required></label>%s</form>' % ''.join(
                            '<button formaction="/sub/%s/%s">دانلود %s</button>' % (u['token'], k, 'هر دو' if k == 'zip' else k.upper()) for k in kinds)
                    else: body += dl_buttons(u['proto'], '/sub/' + u['token'])
                    body += ('<details><summary>روش اتصال</summary><p><b>Android / iPhone:</b> برنامه OpenVPN Connect را نصب کنید، فایل ovpn را باز کنید و Connect بزنید.</p>'
                             '<p><b>Windows / macOS:</b> OpenVPN Connect را نصب کنید، Upload File را بزنید و فایل را انتخاب کنید.</p>'
                             '<p><b>Linux:</b> <bdi dir="ltr">sudo openvpn --config file.ovpn</bdi></p><p>اگر UDP وصل نشد، فایل TCP را امتحان کنید.</p></details>')
                    link = vless_link(n, u)
                    if link: body += '<hr><b>VLESS</b><div class="mono">%s</div><button data-copy="%s">کپی</button>%s' % (E(link), E(link), qr(link))
                return self.html('اشتراک شما', body + '</div>')
        self.send(404, 'Not found')

    def parts(self): return self.path.split('?')[0].strip('/').split('/')

    def do_GET(self):
        try:
            parts = self.parts()
            if len(parts) >= 2 and parts[0] == 'sub': return self.sub(parts[1:])
            pj = load('panel.json')
            if self.server.portal or not hmac.compare_digest(parts[0].encode(), pj['path'].encode()): return self.send(404, 'Not found')
            base, rest = '/' + pj['path'], parts[1:]
            what = rest[0] if rest else ''
            sid, s = self.session()
            if what in ('lang', 'theme') and len(rest) == 2 and rest[1] in ('fa', 'en', 'dark', 'light'):
                return self.redirect(base + '/', [('Set-Cookie', '%s=%s; Path=/; Max-Age=31536000; Secure; SameSite=Lax' % (what, rest[1]))])
            if not s: return self.html('ورود', self.login_form(base))
            if what == 'logout':
                SESSIONS.pop(sid, None); return self.redirect(base + '/')
            view = getattr(self, 'view_' + (what or 'home'), None)
            if view is None: return self.send(404, 'Not found')
            view(base, rest[1:], '<input type="hidden" name="csrf" value="%s">' % s['csrf'], pj, s)
        except ValueError as e:
            self.html('خطا', '<div class="c">%s</div>' % E(e), '', '/' + load('panel.json')['path'], 400)
        except Exception as e:
            print('GET:', repr(e), file=sys.stderr); self.send(500, 'Error')

    def login_form(self, base, msg=''):
        return ('<form class="c" method="post" action="%s/">%s%s<label>رمز عبور<input type="password" name="password" required></label>'
                '<label>کد دومرحله‌ای (در صورت فعال بودن)<input name="code" inputmode="numeric"></label><button style="width:100%%">ورود</button></form>'
                '<p style="text-align:center"><a class="b g" href="%s/lang/en">English</a><a class="b g" href="%s/lang/fa">فارسی</a></p>'
                % (base, msg, field('نام کاربری', 'user', '', 'required'), base, base))

    # ---------- pages ----------
    def view_home(self, base, rest, hidden, pj, s):
        us, live, st = users(), online(), usage()
        nd = nodes(); alive = 0
        for n in nd:
            try: node_call(n, {'op': 'info'}, 3); alive += 1
            except ValueError: pass
        tiles = [('کاربران آنلاین', len(live)), ('کل کاربران', len(us)), ('مصرف امروز', size(st['days'].get(time.strftime('%Y-%m-%d'), 0))),
                 ('نودهای فعال', '%d / %d' % (alive, len(nd)))]
        tiles += [('فعال', sum(bool(active(u)) for u in us.values())), ('نزدیک انقضا', sum(bool(ending(u)) for u in us.values())),
                  ('بدون انقضا', sum(not u['expires'] for u in us.values()))]
        body = '<div class="tiles">' + ''.join('<div class="c"><div class="m">%s</div><b><bdi>%s</bdi></b></div>' % t for t in tiles) + '</div>'
        body += ('<form class="c" method="post" action="%s/act">%s<input type="hidden" name="act" value="create"><input type="hidden" name="proto" value="both">'
                 '<input type="hidden" name="unit" value="d"><b>ساخت سریع کاربر</b><div class="row"><input name="name" placeholder="name" required><input name="amount" type="number" min="0" value="30">'
                 '</div><button>ساخت (Both)</button></form>') % (base, hidden)
        body += '<div class="c"><b>وضعیت سرور</b><div class="m">%s %s</div>' % (flag(geo()), E(os_name()))
        body += ''.join('<div class="row"><span>%s</span><bdi>%d%%</bdi></div><div class="bar"><i style="width:%d%%"></i></div>' % (k, v, v) for k, v in meters()) + '</div>'
        services = [('OpenVPN UDP', UNITS[0]), ('OpenVPN TCP', UNITS[1]), ('پورتال کاربران', 'farzad-panel')]
        if vless(): services.append(('VLESS', 'xray'))
        if load('proxy.json').get('on'): services.append(('پروکسی خروجی', 'redsocks'))
        body += '<div class="c"><b>سرویس‌ها</b>' + ''.join('<div class="row"><bdi>%s</bdi><span>%s</span></div>' % (k, '🟢 فعال' if up(u) else '🔴 خاموش') for k, u in services) + '</div>'
        body += '<div class="c"><b>آخرین کاربران</b>' + ''.join('<div class="row"><bdi>%s</bdi><span>%s</span><span class="%s">%s</span></div>' % (
            E(n), size(u['total']), 'warn' if ending(u) else '', remaining(u)) for n, u in list(us.items())[-5:]) + '</div>'
        self.html('داشبورد', body, '', base)

    def view_network(self, base, rest, hidden, pj, s):
        days = usage()['days']; top = max(days.values(), default=1) or 1
        nic = conf().get('NIC', '')
        month = sum(v for d, v in days.items() if d.startswith(time.strftime('%Y-%m')))
        rx, tx = nic_bytes()
        body = ('<div class="tiles" id="live" data-url="%s/stats"><div class="c"><div class="m">دانلود RX</div><b id="rx">—</b></div><div class="c"><div class="m">آپلود TX</div><b id="tx">—</b></div>'
                '<div class="c"><div class="m">پردازنده (%d هسته)</div><b id="cpu">—</b></div><div class="c"><div class="m">رم / swap</div><b id="ram">—</b></div></div>'
                '<div class="c"><b>ترافیک زنده <bdi>%s</bdi></b><svg viewBox="0 0 100 40" preserveAspectRatio="none" style="width:100%%;height:120px"><polyline id="g" fill="none" stroke="var(--acc)" stroke-width="0.8"/></svg>'
                '<div class="m">بیشترین سرعت ۳ دقیقه اخیر: <bdi id="peak">—</bdi></div><b>منابع (پردازنده)</b><svg viewBox="0 0 100 40" preserveAspectRatio="none" style="width:100%%;height:80px"><polyline id="g2" fill="none" stroke="var(--acc)" stroke-width="0.8"/></svg></div>'
                '<div class="c" id="speeds"></div>') % (base, os.cpu_count() or 1, E(nic))
        body += ''.join('<div class="c"><div class="row"><span>%s</span><bdi>%s</bdi></div></div>' % x for x in [
            ('امروز', size(days.get(time.strftime('%Y-%m-%d'), 0))), ('این ماه', size(month)), ('از زمان روشن شدن سرور', size(rx + tx)), ('مجموع روزهای ثبت‌شده', size(sum(days.values())))])
        body += '<div class="c">'
        body += ''.join('<div class="row"><bdi>%s</bdi><bdi>%s</bdi></div><div class="bar"><i style="width:%d%%"></i></div>' % (d, size(days[d]), 100 * days[d] // top)
                        for d in sorted(days, reverse=True))
        self.html('مصرف شبکه', body + '</div>', 'network', base)

    def view_stats(self, *a):
        rx, tx = nic_bytes(); m = dict(meters())
        mem = {l.split(':')[0]: int(l.split()[1]) for l in read('/proc/meminfo').splitlines()}
        swap = 100 - 100 * mem.get('SwapFree', 0) // mem['SwapTotal'] if mem.get('SwapTotal') else 0
        us, live = users(), online()
        self.send(200, json.dumps({'t': time.time(), 'rx': rx, 'tx': tx, 'cpu': m['پردازنده'], 'ram': m['حافظه'], 'swap': swap,
                                   'users': {n: [us[n]['down'], us[n]['up']] for n in live if n in us}}), 'application/json')

    def view_usage(self, base, rest, hidden, pj, s):
        us, live = users(), online(); total = sum(u['total'] for u in us.values())
        when = lambda t: time.strftime('%m-%d %H:%M', time.localtime(t)) if t else '—'
        ips = {}
        for p in ('udp', 'tcp'):
            for line in read('%s/status-farzad-%s.log' % (RUN, p)).splitlines():
                f = re.split('[,\t]', line)
                if len(f) > 3 and f[0] == 'CLIENT_LIST': ips[f[1]] = f[3]
        body = '<div class="c">%d کاربر | دانلود %s | آپلود %s | مجموع %s</div>' % (
            len(us), size(sum(u['down'] for u in us.values())), size(sum(u['up'] for u in us.values())), size(total))
        body += ''.join('<div class="c"><div class="row"><b dir="ltr">%s</b><bdi>%s</bdi></div><div class="m">%s <bdi>%s</bdi> | آخرین اتصال %s | ساخت %s</div>'
                        '<div class="m">دانلود %s | آپلود %s | امروز %s | سقف %g / %g GB | سهم %d%%</div></div>' % (
                            E(n), size(u['total']), '🟢 آنلاین' if n in live else 'آفلاین', ips.get(n, ''), when(u['last']), when(u['created']),
                            size(u['down']), size(u['up']), size(u['today']), u['daily_gb'], u['total_gb'], 100 * u['total'] // total if total else 0)
                        for n, u in sorted(us.items(), key=lambda x: -x[1]['total']))
        self.html('مصرف کاربران', body or '<div class="c">—</div>', 'usage', base)

    def view_users(self, base, rest, hidden, pj, s):
        node = rest[1] if len(rest) == 2 and rest[0] == 'node' else ''
        tabs = ''.join('<a class="b %s" href="%s/users/node/%s">%s</a>' % ('' if node == n['name'] else 'g', base, n['name'], E(n['name'])) for n in nodes())
        if tabs: tabs = '<p><a class="b %s" href="%s/users">Main</a>%s</p>' % ('g' if node else '', base, tabs)
        if node:
            nd = get_node(node); meta = node_call(nd, {'op': 'info'}); us = node_call(nd, {'op': 'list'})['users']
            host, port, ips, dl = meta['addr'], meta['portal'], meta['ips'], '%s/ndl/%s/' % (base, node)
        else:
            us, ips, dl = listing(), server_ips(), base + '/dl/'
            host, port = self.headers.get('Host', '').split(':')[0], conf().get('PORTAL_PORT', 8089)
        body = tabs + '<a class="b" href="%s/new">+ کاربر جدید</a><input id="q" placeholder="جستجو">' % base
        for n, u in us.items():
            def form(act, label, cls='g', inner='', ask=''):
                return ('<form method="post" action="%s/act" style="display:inline" data-confirm="%s">%s<input type="hidden" name="node" value="%s"><input type="hidden" name="name" value="%s">'
                        '<input type="hidden" name="act" value="%s">%s<button class="%s">%s</button></form>') % (base, ask, hidden, E(node), E(n), act, inner, cls, label)
            link = 'https://%s:%s/sub/%s' % (host, port, u['token']) if u['token'] else ''
            state = '🔴 ' if not u['active'] else '🟠 رو به پایان ' if u['ending'] else '🟢 '
            card = '<div class="c" data-u="%s %s"><div class="row"><b dir="ltr">#%s %s</b><span>%s%s</span></div>' % (E(n.lower()), u['port'] or '', u['id'], E(n), state, u['left'])
            card += '<div class="m">%s | پورت %s%s</div>' % (u['proto'].upper(), u['port'] or 'مشترک', ' | %g Mbps' % u['speed'] if u['speed'] else '')
            if u['expires'] and u['created'] and u['expires'] > u['created']:
                card += '<div class="bar"><i style="width:%d%%"></i></div>' % max(0, min(100, 100 * (u['expires'] - time.time()) // (u['expires'] - u['created'])))
            if u['dlpass']: card += '<div class="row"><span class="m">رمز دانلود: <bdi>%s</bdi></span><button class="g" style="flex:none" data-copy="%s">کپی</button></div>' % (E(u['dlpass']), E(u['dlpass']))
            card += '<div class="m">%s%s | امروز %s%s | %s</div>' % (size(u['total']), ' / %g GB' % u['total_gb'] if u['total_gb'] else '', size(u['today']),
                        ' / %g GB' % u['daily_gb'] if u['daily_gb'] else '', ('آنلاین ' + u['live']) if u['live'] else 'آفلاین')
            card += dl_buttons(u['proto'], dl + n)
            if link:
                card += '<details><summary>لینک و QR</summary><div class="mono">%s</div><button class="g" data-copy="%s">کپی لینک ساب</button>%s' % (E(link), E(link), qr(link))
                if u['vless']: card += '<b>VLESS</b><div class="mono">%s</div><button class="g" data-copy="%s">کپی VLESS</button>%s' % (E(u['vless']), E(u['vless']), qr(u['vless']))
                card += '</details>'
            edit = ('<label>پروتکل<select name="proto">%s</select></label><label>IP داخل کانفیگ<select name="addr">%s</select></label>' % (
                options([('both', 'Both'), ('udp', 'UDP'), ('tcp', 'TCP')], u['proto']),
                options([('', 'پیش‌فرض')] + [(i, i) for i in dict.fromkeys(ips + ([u['addr']] if u['addr'] else []))], u['addr'])))
            edit += field('سقف کلی GB (۰ = بدون سقف)', 'total_gb', '%g' % u['total_gb']) + field('سقف روزانه GB', 'daily_gb', '%g' % u['daily_gb']) + field('سرعت Mbps (۰ = آزاد)', 'speed', '%g' % u['speed']) + field('پورت (۰ = مشترک)', 'port', u['port'])
            add = '<div class="row"><input name="amount" type="number" min="1" placeholder="زمان" required>%s</div>' % UNIT_SELECT
            card += '<details><summary>ویرایش</summary>%s%s%s%s%s</details></div>' % (
                form('add', 'افزودن زمان', inner=add), form('edit', 'ذخیره', inner=edit), form('reset', 'صفر کردن مصرف', ask='مصرف صفر شود؟'),
                form('toggle', 'غیرفعال کردن' if u['enabled'] else 'فعال کردن'),
                form('unlimited', 'نامحدود کردن زمان') + form('newlink', 'لینک جدید', ask='لینک قبلی باطل می‌شود') + form('newpass', 'رمز دانلود جدید') + form('delete', 'حذف', 'r', ask='کاربر حذف شود؟'))
            body += card
        self.html('کاربران', body, 'users', base)

    def view_new(self, base, rest, hidden, pj, s):
        places = [('', '%s Main' % flag(geo()), server_ips())]
        for n in nodes():
            try:
                i = node_call(n, {'op': 'info'}, 4); places.append((n['name'], '%s %s' % (flag(i['country']), n['name']), i['ips']))
            except ValueError: pass
        ips = ''.join('<option value="%s" data-n="%s">%s%s</option>' % (E(i), E(k), E(i), ' — پیش‌فرض' if x == 0 else '') for k, _, l in places for x, i in enumerate(l))
        body = '<form class="c" method="post" action="%s/act">%s<input type="hidden" name="act" value="create">' % (base, hidden)
        body += field('نام کاربر (انگلیسی)', 'name', '', 'required maxlength="32" pattern="[A-Za-z0-9_\\-]+"')
        body += '<label>پروتکل<select name="proto">%s</select></label>' % options([('both', 'Both (هر دو)'), ('udp', 'UDP'), ('tcp', 'TCP')])
        body += '<label>لوکیشن (نود)<select name="node" id="node">%s</select></label>' % options([(k, t) for k, t, _ in places])
        body += '<label>IP داخل کانفیگ<select name="addr" id="addr">%s</select></label>' % ips
        body += field('مدت (۰ = نامحدود)', 'amount', '30', 'type="number" min="0"') + '<label>واحد%s</label>' % UNIT_SELECT
        body += field('پورت (خالی = خودکار، ۰ = مشترک)', 'port', '', 'type="number"') + field('سرعت Mbps (۰ = آزاد)', 'speed', '0') + field('سقف روزانه GB', 'daily_gb', '0') + field('سقف کلی GB', 'total_gb', '0')
        self.html('ساخت کاربر', body + '<button style="width:100%">ساخت کاربر</button></form>', 'new', base)

    def view_dl(self, base, rest, *a):
        if len(rest) != 2 or rest[0] not in users(): return self.send(404, 'Not found')
        u = users()[rest[0]]; self.download(rest[0], rest[1], lambda p: ovpn(rest[0], p), u['proto'])

    def view_ndl(self, base, rest, *a):
        if len(rest) != 3 or not NAME_RE.match(rest[1]): return self.send(404, 'Not found')
        nd = get_node(rest[0]); u = node_call(nd, {'op': 'list'})['users'].get(rest[1])
        if not u: return self.send(404, 'Not found')
        self.download(rest[1], rest[2], lambda p: node_call(nd, {'op': 'ovpn', 'name': rest[1], 'proto': p})['text'], u['proto'])

    def view_nodes(self, base, rest, hidden, pj, s):
        body = '<div class="c"><b>%s Main</b><div class="m">پنل + خروجی · %s</div></div>' % (flag(geo()), E(' ، '.join(server_ips())))
        for n in nodes():
            try:
                i = node_call(n, {'op': 'info'}, 5)
                st = '%s · %s · آنلاین %d · %s' % (E(' ، '.join(i['ips'])), E(i['os']), i['online'], '🟢 فعال' if i['up'] else '🔴 سرویس خاموش')
                f = flag(i['country'])
            except ValueError as e: st, f = '🔴 ' + E(e), '🌐'
            body += '<div class="c"><b>%s %s</b><div class="m">%s</div><form method="post" action="%s/nodedel" data-confirm="نود حذف شود؟">%s<input type="hidden" name="name" value="%s"><button class="r">حذف</button></form></div>' % (
                f, E(n['name']), st, base, hidden, E(n['name']))
        body += ('<form class="c" method="post" action="%s/nodeadd">%s<b>ساخت نود جدید</b><p class="m">۱) روی سرور جدید دستور نصب Farzad را اجرا کنید. ۲) دستور farzad را بزنید و گزینه Node link را انتخاب کنید. ۳) لینک را اینجا بگذارید.</p>%s%s<button>اتصال و تست</button></form>' % (
            base, hidden, field('نام نود (انگلیسی)', 'name', '', 'required'), field('لینک نود', 'link', '', 'required dir="ltr"')))
        body += ('<div class="c"><b>🇮🇷 رله ایران (تانل BackPack)</b><p class="m">روی سرور ایران دستور farzad نیست؛ BackPack را از منوی farzad همین سرور (گزینه Tunnel) راه‌اندازی کنید، سپس IP ایران را در تنظیمات به آدرس‌های اضافه بدهید و هنگام ساخت کاربر انتخابش کنید.</p>'
                 '<div class="mono">Setup Iran: Reverse · TCP · port 2026 · forward %s,%s · UDP y · Turbo</div></div>') % (conf()['UDP_PORT'], conf()['TCP_PORT'])
        self.html('نودها', body, 'nodes', base)

    def view_backup(self, base, rest, hidden, pj, s):
        body = '<form class="c" method="post" action="%s/backup">%s<p class="m">بکاپ کلیدهای خصوصی را دارد. بکاپ خودکار روزانه: ۷ نسخه.</p><button>دانلود بکاپ الان</button></form>' % (base, hidden)
        body += ('<form class="c" method="post" enctype="multipart/form-data" action="%s/upload" data-confirm="بکاپ وارد شود؟ فقط فایل خودتان">%s<b>وارد کردن بکاپ</b>'
                 '<input type="file" name="backup" accept=".gz" required><select name="mode"><option value="merge">افزودن کاربران (تکراری رد شود)</option>'
                 '<option value="full">بازیابی کامل با گواهی‌ها</option></select><button>وارد کردن</button></form>') % (base, hidden)
        for p in sorted(glob.glob(BACKUPS + '/farzad-*.tar.gz'), reverse=True):
            name = os.path.basename(p)
            body += '<form class="c row" method="post" action="%s/restore" data-confirm="داده فعلی جایگزین شود؟">%s<input type="hidden" name="file" value="%s"><bdi>%s</bdi><button class="g">بازیابی</button></form>' % (base, hidden, name, name)
        self.html('بکاپ', body, 'backup', base)

    def view_advanced(self, base, rest, hidden, pj, s):
        p = load('proxy.json')
        body = ('<form class="c" method="post" action="%s/proxy">%s<b>پروکسی و سرورهای خروجی خودم</b><p class="m">فقط TCP از پروکسی رد می‌شود؛ UDP از همین سرور. QUIC بسته می‌شود. پروکسی عمومی رایگان ناپایدار و ناامن است. '
                'برای ساخت سرور خروجی خودتان، روی آن سرور farzad را بزنید (گزینه 19).</p>') % (base, hidden)
        body += '<label>وضعیت<select name="on">%s</select></label>' % options([('0', 'خاموش'), ('1', 'روشن')], '1' if p.get('on') else '0')
        body += '<label>نوع پیش‌فرض<select name="type">%s</select></label>' % options([(x, x) for x in ('socks5', 'socks4', 'http')], p.get('type', 'socks5'))
        body += '<label>فهرست، هر خط یکی: socks5://user:pass@host:port<textarea name="list" dir="ltr" rows="5" style="width:100%%">%s</textarea></label>' % E(p.get('text', ''))
        body += field('تغییر هر چند دقیقه (۰ = فقط هنگام خرابی)', 'minutes', p.get('minutes', 0))
        body += '<label>اگر همه خراب بودند<select name="direct">%s</select></label>' % options([('0', 'قطع بماند'), ('1', 'مستقیم وصل شود (IP سرور دیده می‌شود)')], '1' if p.get('direct') else '0')
        body += '<button>ذخیره</button></form><form method="post" action="%s/proxytest">%s<button class="g">تست همه</button></form>' % (base, hidden)
        body += '<div class="c"><b>VLESS + Reality</b><p class="m">%s</p></div>' % (
            'فعال روی پورت %s' % vless()['port'] if vless() else 'از منوی ترمینال farzad گزینه VLESS را انتخاب کنید.')
        body += '<div class="c"><b>سرویس</b><br><form method="post" action="%s/restart" data-confirm="سرویس ری‌استارت شود؟">%s<button class="g">ری‌استارت OpenVPN</button></form><a class="b g" href="%s/log">گزارش</a></div>' % (base, hidden, base)
        self.html('پیشرفته', body, 'advanced', base)

    def view_log(self, base, *a):
        out = sh('journalctl', '-u', UNITS[0], '-u', UNITS[1], '-u', 'farzad-panel', '-n', '80', '--no-pager').stdout
        self.html('گزارش سرویس', '<pre class="c mono" style="white-space:pre-wrap">%s</pre>' % E(out), 'advanced', base)

    def view_settings(self, base, rest, hidden, pj, s):
        c = conf()
        body = '<form class="c" method="post" action="%s/server">%s<b>آدرس پنل و کانفیگ‌ها</b>' % (base, hidden)
        body += field('IP یا دامنه', 'addr', c['ADDR'], 'dir="ltr"') + field('پورت پنل', 'panel_port', c.get('PANEL_PORT', 8080), 'type="number"')
        body += field('مسیر پنل', 'path', pj['path'], 'dir="ltr"') + field('DNS', 'dns', c.get('DNS', '1.1.1.1'), 'dir="ltr"')
        body += field('IP های اضافه (با فاصله)', 'ips', ' '.join(pj.get('extra_ips', [])), 'dir="ltr"') + '<button>ذخیره</button></form>'
        body += '<form class="c" method="post" action="%s/account">%s%s<label>رمز فعلی<input type="password" name="old" required></label><label>رمز جدید (حداقل ۸ حرف)<input type="password" name="new" minlength="8" required></label><button>تغییر</button></form>' % (
            base, hidden, field('نام کاربری', 'user', pj['user'], 'required'))
        if pj.get('totp'):
            body += '<form class="c" method="post" action="%s/totp">%s<b>ورود دومرحله‌ای: روشن</b>%s<button class="r">خاموش کردن</button></form>' % (base, hidden, field('کد ۶ رقمی', 'code', '', 'required'))
        else:
            new = s.setdefault('totp', base64.b32encode(secrets.token_bytes(20)).decode())
            uri = 'otpauth://totp/Farzad:%s?secret=%s&issuer=Farzad' % (quote(pj['user']), new)
            body += '<form class="c" method="post" action="%s/totp">%s<b>ورود دومرحله‌ای: خاموش</b>%s<div class="mono">%s</div>%s<button>روشن کردن</button></form>' % (
                base, hidden, qr(uri), new, field('کد ۶ رقمی', 'code', '', 'required'))
        body += '<div class="c"><b>ادمین‌ها</b><div><bdi>%s</bdi> (اصلی)</div>' % E(pj['user'])
        for a in pj.get('admins', {}):
            body += '<form class="row" method="post" action="%s/admin" data-confirm="حذف شود؟">%s<input type="hidden" name="delete" value="%s"><bdi>%s</bdi><button class="r">حذف</button></form>' % (base, hidden, E(a), E(a))
        body += '<form method="post" action="%s/admin">%s%s<label>رمز<input type="password" name="new" minlength="8" required></label><label>تکرار رمز<input type="password" name="again" required></label><button>افزودن ادمین</button></form></div>' % (
            base, hidden, field('ادمین جدید', 'user', '', 'required'))
        body += '<div class="c"><a class="b g" href="%s/lang/fa">فارسی</a><a class="b g" href="%s/lang/en">English</a><a class="b g" href="%s/theme/dark">تم تیره</a><a class="b g" href="%s/theme/light">تم روشن</a></div>' % ((base,) * 4)
        self.html('تنظیمات', body, 'settings', base)

    def view_support(self, base, *a): self.html('حمایت از Farzad', support_body(), 'support', base)

    # ---------- actions ----------
    def do_POST(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
            big = self.parts()[-1:] == ['upload'] and self.session()[1]
            if not 0 <= length <= (8000000 if big else 20000): return self.send(413, 'Too large')
            raw = self.rfile.read(length)  # read first, so error replies are not cut by a reset
            parts = self.parts(); pj = load('panel.json')
            if len(parts) >= 3 and parts[0] == 'sub':
                return self.sub(parts[1:], {k: v[0] for k, v in parse_qs(raw.decode()).items()})
            if self.server.portal: return self.send(404, 'Not found')
            if parts == ['api']: return self.do_api(pj, raw)
            if not hmac.compare_digest(parts[0].encode(), pj['path'].encode()): return self.send(404, 'Not found')
            base, what = '/' + pj['path'], parts[1] if len(parts) > 1 else ''
            sid, s = self.session()
            ctype = self.headers.get('Content-Type', '')
            if what == 'upload' and s and ctype.startswith('multipart/form-data'):
                msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(b'Content-Type: ' + ctype.encode() + b'\r\n\r\n' + raw)
                f = {}
                for part in msg.iter_parts():
                    key = part.get_param('name', header='content-disposition'); data = part.get_payload(decode=True) or b''
                    f[key] = data if key == 'backup' else data.decode()
            else: f = {k: v[0] for k, v in parse_qs(raw.decode()).items()}
            if not s: return self.login(base, pj, f)
            if not hmac.compare_digest(f.get('csrf', '').encode(), s['csrf'].encode()): return self.send(403, 'Forbidden')
            action = getattr(self, 'post_' + what, None)
            if action is None: return self.send(404, 'Not found')
            try: target = action(base, f, pj, s)
            except ValueError as e: return self.html('خطا', '<div class="c">%s</div>' % E(e), '', base, 400)
            if target: self.redirect(target)
        except Exception as e:
            print('POST:', repr(e), file=sys.stderr); self.send(500, 'Error')

    def do_api(self, pj, raw):
        js = lambda code, d: self.send(code, json.dumps(d), 'application/json')
        key = pj.get('apikey')
        if not key or not hmac.compare_digest(self.headers.get('Authorization', '').encode(), ('Bearer ' + key).encode()): return js(403, {'error': 'کلید نود نادرست است'})
        try: js(200, api(json.loads(raw)))
        except ValueError as e: js(400, {'error': str(e)})

    def login(self, base, pj, f):
        ip, now = self.client_address[0], time.time()
        FAILS[ip] = [t for t in FAILS.get(ip, []) if now - t < 600]
        if len(FAILS[ip]) >= 5: return self.html('ورود', self.login_form(base, '<p>تلاش زیاد. ۱۰ دقیقه بعد.</p>'), code=429)
        ok = check_pw(f.get('password', ''), pj['hash'])
        if f.get('user') in pj.get('admins', {}): ok = check_pw(f.get('password', ''), pj['admins'][f['user']])
        else: ok = ok and f.get('user') == pj['user']
        if ok and (not pj.get('totp') or totp_ok(pj['totp'], f.get('code', ''))):
            sid = secrets.token_urlsafe(32)
            SESSIONS[sid] = {'until': now + 43200, 'csrf': secrets.token_urlsafe(24)}
            return self.redirect(base + '/', [('Set-Cookie', 'fz=%s; Path=/; HttpOnly; Secure; SameSite=Strict' % sid)])
        FAILS[ip].append(now)
        self.html('ورود', self.login_form(base, '<p>نام، رمز یا کد اشتباه است.</p>'), code=401)

    def post_act(self, base, f, pj, s):
        node = f.pop('node', '')
        if node:
            node_call(get_node(node), dict(f, op='act', csrf=''), 120); return base + '/users/node/' + node
        operate(f); return base + '/users'

    def post_nodeadd(self, base, f, pj, s): add_node(f.get('name', ''), f.get('link', '')); return base + '/nodes'
    def post_nodedel(self, base, f, pj, s):
        save('nodes.json', {'nodes': [n for n in nodes() if n['name'] != f.get('name')]}); return base + '/nodes'
    def post_proxy(self, base, f, pj, s): set_proxy(f); return base + '/advanced'

    def post_server(self, base, f, pj, s):
        addr, dns, path = f.get('addr', ''), f.get('dns', ''), f.get('path', '')
        ips = f.get('ips', '').split(); port = f.get('panel_port', '')
        if not all(ADDR_RE.match(i) for i in [addr, *ips]) or not re.match(r'\d{1,3}(\.\d{1,3}){3}\Z', dns): raise ValueError('آدرس نامعتبر')
        if not re.match(r'[A-Za-z0-9_-]{6,64}\Z', path) or path in ('sub', 'api'): raise ValueError('مسیر باید ۶ تا ۶۴ حرف انگلیسی یا عدد باشد')
        c = conf()
        if not port.isdigit() or not 0 < int(port) < 65536 or port in (c['TCP_PORT'], c.get('PORTAL_PORT', '8089')): raise ValueError('پورت نامعتبر')
        moved = port != c.get('PANEL_PORT') or dns != c.get('DNS', '1.1.1.1')
        c.update(ADDR=addr, DNS=dns, PANEL_PORT=port)
        with LOCK:
            write(DIR + '/farzad.conf', ''.join('%s=%s\n' % kv for kv in c.items()))
            pj.update(path=path, extra_ips=ips); save('panel.json', pj)
        vless_sync()
        host = self.headers.get('Host', '').split(':')[0]
        if moved: sh('systemctl', 'start', '--no-block', 'farzad-apply')
        return 'https://%s:%s/%s/settings' % (host, port, path) if moved else '/%s/settings' % path

    def post_account(self, base, f, pj, s):
        if not check_pw(f.get('old', ''), pj['hash']): raise ValueError('رمز فعلی اشتباه است')
        if len(f.get('new', '')) < 8 or not f.get('user'): raise ValueError('رمز کوتاه است')
        pj.update(user=f['user'], hash=hash_pw(f['new'])); save('panel.json', pj); SESSIONS.clear()
        return base + '/'

    def post_totp(self, base, f, pj, s):
        secret = pj.get('totp') or s.get('totp', '')
        if not secret or not totp_ok(secret, f.get('code', '')): raise ValueError('کد اشتباه است')
        if pj.pop('totp', None) is None: pj['totp'] = secret
        s.pop('totp', None); save('panel.json', pj)
        return base + '/settings'

    def post_backup(self, base, f, pj, s):
        with LOCK: data = backup_bytes()
        self.file(data, 'farzad-backup-%s.tar.gz' % time.strftime('%Y%m%d'), 'application/gzip')

    def post_restore(self, base, f, pj, s):
        name = f.get('file', '')
        if not re.match(r'farzad-\d{8}\.tar\.gz\Z', name) or not os.path.exists(BACKUPS + '/' + name): raise ValueError('فایل پیدا نشد')
        with LOCK, tarfile.open(BACKUPS + '/' + name) as tar:
            extract(tar)
        sh('systemctl', 'start', '--no-block', 'farzad-apply')
        return base + '/backup'

    def post_upload(self, base, f, pj, s):
        try:
            tar = tarfile.open(fileobj=io.BytesIO(f.get('backup', b'')), mode='r:gz')
            with LOCK, tar:
                if f.get('mode') == 'merge': merge(tar)
                else:
                    daily_backup(); extract(tar); sh('systemctl', 'start', '--no-block', 'farzad-apply')
        except (tarfile.TarError, KeyError, OSError, EOFError): raise ValueError('فایل بکاپ معتبر نیست')
        enforce(); return base + '/users'

    def post_admin(self, base, f, pj, s):
        user, pw, admins = f.get('user', ''), f.get('new', ''), pj.get('admins', {})
        if f.get('delete'): admins.pop(f['delete'], None)
        else:
            if not NAME_RE.match(user) or user == pj['user']: raise ValueError('نام نامعتبر')
            if len(pw) < 8 or pw != f.get('again'): raise ValueError('رمز کوتاه است یا تکرارش فرق دارد')
            admins[user] = hash_pw(pw)
        pj['admins'] = admins; save('panel.json', pj); SESSIONS.clear(); return base + '/'

    def post_proxytest(self, base, f, pj, s):
        rows = ''.join('<div class="row"><bdi>%s:%s</bdi><span>%s</span></div>' % (E(p['host']), p['port'], '🟢' if proxy_works(p) else '🔴')
                       for p in load('proxy.json').get('list', [])[:20])
        self.html('تست پروکسی', '<div class="c">%s</div>' % (rows or '—'), 'advanced', base)

    def post_restart(self, base, f, pj, s):
        if sh('systemctl', 'restart', *UNITS).returncode: raise ValueError('ری‌استارت ناموفق بود')
        return base + '/advanced'

def dl_buttons(proto, prefix):
    out = ''.join('<a class="b g" href="%s/%s">فایل %s</a>' % (prefix, p, p.upper()) for p in (['udp', 'tcp'] if proto == 'both' else [proto]))
    return out + ('<a class="b" href="%s/zip">دانلود هر دو</a>' % prefix if proto == 'both' else '')

class Server(ThreadingHTTPServer):
    daemon_threads = True; allow_reuse_address = True
    def __init__(self, addr, ctx, portal=False):
        self.ctx, self.portal = ctx, portal; super().__init__(addr, H)
    def finish_request(self, request, client):  # TLS handshake runs in the worker thread
        request.settimeout(30)
        try: tls = self.ctx.wrap_socket(request, server_side=True)
        except (OSError, ssl.SSLError): return
        try: super().finish_request(tls, client)
        finally: tls.close()

def worker():
    tick = 0
    while True:
        jobs = [account, enforce, shape, vless_sync] + ([rotate] if tick % 3 == 0 else []) + ([daily_backup, health] if tick % 6 == 0 else [])
        for job in jobs:
            try: job()
            except (Exception, SystemExit) as e: print(job.__name__, e, file=sys.stderr)
        tick += 1; time.sleep(10)

def main():
    cmd = sys.argv[1:2]
    if cmd == ['forget']:  # drop old data when the menu adds or deletes a user
        meta = load('users.json'); meta.pop(sys.argv[2], None); save('users.json', meta); forget_usage(sys.argv[2])
        if os.path.exists(CCD + '/' + sys.argv[2]): os.remove(CCD + '/' + sys.argv[2])
        return
    if cmd == ['setpass']:
        pj = load('panel.json')
        pj.update(user=sys.argv[2], hash=hash_pw(sys.stdin.readline().rstrip('\n'))); pj.pop('totp', None); pj.setdefault('path', secrets.token_hex(8))
        return save('panel.json', pj)
    if cmd == ['user']:  # terminal menu: add / files / del / list
        op = sys.argv[2]
        try:
            if op == 'list': return print('\n'.join(names()) or '(no users)')
            name = sys.argv[3]
            if op == 'del': delete_user(name); return print('Deleted.')
            proto = {'1': 'udp', '2': 'tcp'}.get(sys.argv[4], 'both')
            if op == 'add': create_user(name, proto, '', 0)
            if name not in users(): sys.exit('No such user.')
            out = ROOT + '/root/farzad-clients/' + name
            shutil.rmtree(out, ignore_errors=True); os.makedirs(out, mode=0o700)
            ps = ['udp', 'tcp'] if proto == 'both' else [proto]
            for p in ps: write('%s/%s-%s.ovpn' % (out, name, p), ovpn(name, p))
            if len(ps) == 2:
                with zipfile.ZipFile('%s/%s-both.zip' % (out, name), 'w') as z:
                    for p in ps: z.write('%s/%s-%s.ovpn' % (out, name, p), '%s-%s.ovpn' % (name, p))
            print('Files are in ' + out)
        except ValueError:
            sys.exit('Failed: check the name (it may already exist).')
        return
    if cmd == ['totp']:
        pj = load('panel.json')
        if pj.pop('totp', None): save('panel.json', pj); return print('Two-factor sign-in is OFF.')
        secret = base64.b32encode(secrets.token_bytes(20)).decode()
        uri = 'otpauth://totp/Farzad:%s?secret=%s&issuer=Farzad' % (quote(pj['user']), secret)
        print(sh('qrencode', '-t', 'ANSIUTF8', uri).stdout + 'Key: ' + secret)
        if not totp_ok(secret, input('Enter the 6-digit code: ')): sys.exit('Wrong code. Nothing changed.')
        pj['totp'] = secret; save('panel.json', pj); return print('Two-factor sign-in is ON.')
    if cmd == ['vless-sync']: return vless_sync()
    if cmd == ['whoami']: return print('Username: ' + load('panel.json')['user'])
    if cmd == ['url']: return print('https://%s:%s/%s/' % (conf()['ADDR'], conf().get('PANEL_PORT', 8080), load('panel.json')['path']))
    if cmd == ['nodelink']: return print(node_link())
    if cmd == ['path']:
        if not re.match(r'[A-Za-z0-9_-]{6,64}\Z', sys.argv[2]) or sys.argv[2] in ('sub', 'api'): sys.exit('Use 6-64 letters or numbers.')
        pj = load('panel.json'); pj['path'] = sys.argv[2]; return save('panel.json', pj)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(DIR + '/panel.crt', DIR + '/panel.key')
    portal = Server(('0.0.0.0', int(conf().get('PORTAL_PORT', 8089))), ctx, portal=True)
    threading.Thread(target=portal.serve_forever, daemon=True).start()
    threading.Thread(target=worker, daemon=True).start()
    Server(('0.0.0.0', int(conf().get('PANEL_PORT', 8080))), ctx).serve_forever()

if __name__ == '__main__': main()
FARZAD_EOF
cat > /usr/local/bin/farzad <<'FARZAD_EOF'
#!/usr/bin/env bash
# Farzad Panel menu | @last_circle_king | @AMIRREZAPINGX @FARZAD_KM12345
set -uo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run as root."; exit 1; }
DIR=/etc/farzad
UNITS="openvpn-server@farzad-udp openvpn-server@farzad-tcp"
PY="python3 /usr/local/lib/farzad/panel.py"
[ -f "$DIR/farzad.conf" ] || { echo "Farzad is not installed."; exit 1; }
umask 077

load() { . "$DIR/farzad.conf"; }
setconf() { if grep -q "^$1=" "$DIR/farzad.conf"; then sed -i "s|^$1=.*|$1=$2|" "$DIR/farzad.conf"; else echo "$1=$2" >> "$DIR/farzad.conf"; fi; load; }
apply() { /usr/local/sbin/farzad-apply && echo "Applied."; }
free_port() { [[ $1 =~ ^[0-9]{1,5}$ ]] && ((10#$1>0 && 10#$1<65536)) && [ -z "$(ss -H -ltn "sport = :$1")" ]; }

account() {
  local u p; read -rp "New username: " u; read -rsp "New password (min 8): " p; echo
  [ -n "$u" ] && [ ${#p} -ge 8 ] || { echo "Invalid."; return; }
  printf '%s\n' "$p" | $PY setpass "$u" && systemctl restart farzad-panel && echo "Saved (two-factor is now off)."
}
panel_port() {
  local p; read -rp "New panel port [$PANEL_PORT]: " p
  free_port "$p" || { echo "Port is invalid or busy."; return; }
  setconf PANEL_PORT "$p"; apply; $PY url
}
panel_path() { local p; read -rp "New panel path: " p; $PY path "$p" && systemctl restart farzad-panel && $PY url; }
server_ip() {
  local a; read -rp "New IP or domain [$ADDR]: " a; a=${a:-$ADDR}
  [[ $a =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid."; return; }
  setconf ADDR "$a"; apply
}
domain() {
  local d; read -rp "Domain (must already point to this server): " d
  [[ $d =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || { echo "Invalid domain."; return; }
  if command -v apt-get >/dev/null; then apt-get install -y -qq certbot; else dnf install -y -q certbot; fi
  iptables -I INPUT -p tcp --dport 80 -j ACCEPT
  if certbot certonly --standalone -d "$d" --non-interactive --agree-tos --register-unsafely-without-email; then
    mkdir -p /etc/letsencrypt/renewal-hooks/deploy
    cat > /etc/letsencrypt/renewal-hooks/deploy/farzad.sh <<EOF
#!/bin/sh
cp /etc/letsencrypt/live/$d/fullchain.pem $DIR/panel.crt
cp /etc/letsencrypt/live/$d/privkey.pem $DIR/panel.key
chmod 600 $DIR/panel.key
systemctl restart farzad-panel
EOF
    chmod 755 /etc/letsencrypt/renewal-hooks/deploy/farzad.sh
    /etc/letsencrypt/renewal-hooks/deploy/farzad.sh
    setconf ADDR "$d"; apply; $PY url
  else echo "Certificate failed. Check DNS and that port 80 is free."; fi
  iptables -D INPUT -p tcp --dport 80 -j ACCEPT
}
users_menu() {
  local c n p
  echo "1) Add  2) List  3) Get config  4) Delete"; read -rp "Choose: " c
  [ "$c" = 2 ] && { $PY user list; return; }
  read -rp "User name: " n
  [[ $n =~ ^[A-Za-z0-9_-]{1,32}$ ]] || { echo "Invalid name."; return; }
  case "$c" in
    1|3) echo "1) UDP  2) TCP  3) Both"; read -rp "Protocol [3]: " p
         $PY user "$([ "$c" = 1 ] && echo add || echo files)" "$n" "${p:-3}" ;;
    4) read -rp "Delete $n? (y/N): " p; [ "$p" = y ] && $PY user del "$n" && systemctl restart $UNITS ;;
  esac
}
restart_all() { rm -f "$DIR/stopped"; systemctl restart farzad-nat farzad-panel $UNITS && echo OK; }
stop_all() { touch "$DIR/stopped"; systemctl stop $UNITS; echo "OpenVPN stopped. The panel stays on."; }
update() {
  local u t; read -rp "install.sh URL [${REPO:-none}]: " u; u=${u:-${REPO:-}}
  [[ $u == https://* ]] || { echo "An https:// URL is needed."; return; }
  t=$(mktemp)
  if curl -fsSL "$u" -o "$t" && bash -n "$t"; then setconf REPO "$u"; bash "$t" --update; rm -f "$t"; exit 0; fi
  echo "Download failed."; rm -f "$t"
}
backup() {
  local f=/root/farzad-backup-$(date +%Y%m%d-%H%M%S).tar.gz
  tar czf "$f" -C / etc/farzad etc/openvpn/farzad-crl.pem $(cd / && ls etc/openvpn/server/farzad-*) && echo "Saved: $f"
}
restore() {
  local f y; read -rp "Backup file path: " f
  [ -f "$f" ] || { echo "File not found."; return; }
  read -rp "Replace current data? Use only your own backup. (y/N): " y; [ "$y" = y ] || return 0
  tar xzf "$f" -C / || { echo "Restore failed."; return; }
  load; setconf NIC "$(ip -4 route show default | awk '{print $5; exit}')"; apply
}
uninstall() {
  local y; read -rp "Remove Farzad and ALL users? Type yes: " y; [ "$y" = yes ] || return 0
  systemctl disable --now $UNITS farzad-nat farzad-panel >/dev/null 2>&1
  [ -f /etc/systemd/system/farzad-exit.service ] && systemctl disable --now farzad-exit && rm -f /etc/systemd/system/farzad-exit.service
  [ -f "$DIR/vless.json" ] && systemctl disable --now xray >/dev/null 2>&1
  grep -q '"on": true' "$DIR/proxy.json" 2>/dev/null && systemctl stop redsocks
  rm -rf "$DIR" /usr/local/lib/farzad /usr/local/share/farzad /etc/openvpn/farzad-ccd /etc/openvpn/server/farzad-* /etc/openvpn/farzad-crl.pem
  rm -f /etc/systemd/system/farzad-{nat,panel,apply}.service /usr/local/sbin/farzad-{nat,apply} /etc/sysctl.d/99-farzad.conf \
        /etc/letsencrypt/renewal-hooks/deploy/farzad.sh /usr/local/bin/farzad
  systemctl daemon-reload
  echo "Removed. Client files stay in /root/farzad-clients."; exit 0
}
enable_vless() {
  [ -f "$DIR/vless.json" ] && { echo "VLESS is already on. Links are in the web panel."; return; }
  local p s y keys key pbk
  read -rp "Install Xray with the official XTLS script? (y/N): " y; [ "$y" = y ] || return 0
  read -rp "VLESS port [443]: " p; p=${p:-443}
  free_port "$p" || { echo "Port is invalid or busy."; return; }
  read -rp "Cover site (SNI) [www.microsoft.com]: " s; s=${s:-www.microsoft.com}
  [[ $s =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid."; return; }
  bash -c "$(curl -fsSL https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install || { echo "Xray install failed."; return; }
  keys=$(/usr/local/bin/xray x25519)
  key=$(echo "$keys" | grep -iE '^Private ?key' | head -1 | awk '{print $NF}')
  pbk=$(echo "$keys" | grep -iE '^(Public ?key|Password)' | head -1 | awk '{print $NF}')
  [ -n "$key" ] && [ -n "$pbk" ] || { echo "Could not read Xray keys."; return; }
  printf '{"port":%d,"sni":"%s","key":"%s","pbk":"%s","sid":"%s"}\n' "$p" "$s" "$key" "$pbk" "$(openssl rand -hex 8)" > "$DIR/vless.json"
  setconf VLESS_PORT "$p"; systemctl enable -q xray; $PY vless-sync; systemctl restart farzad-nat farzad-panel xray
  echo "VLESS is on. Each user's link and QR are in the web panel."
}
exit_server() {
  local main u p port=1080
  command -v apt-get >/dev/null || { echo "Ubuntu/Debian only."; return; }
  echo "This turns THIS server into a SOCKS5 exit for your main server."
  read -rp "Main server IP: " main; read -rp "SOCKS user: " u; read -rsp "SOCKS password (letters/numbers, min 8): " p; echo
  [[ $main =~ ^[0-9.]+$ && $u =~ ^[A-Za-z0-9_-]+$ && $p =~ ^[A-Za-z0-9_-]{8,}$ ]] || { echo "Invalid input."; return; }
  apt-get install -y -qq microsocks iptables || return
  cat > /etc/systemd/system/farzad-exit.service <<EOF
[Unit]
Description=Farzad SOCKS5 exit
After=network-online.target

[Service]
ExecStartPre=/bin/sh -c 'iptables -C INPUT -p tcp --dport $port ! -s $main -j DROP || iptables -I INPUT -p tcp --dport $port ! -s $main -j DROP'
ExecStart=$(command -v microsocks) -p $port -u $u -P $p
DynamicUser=no
Restart=always

[Install]
WantedBy=multi-user.target
EOF
  chmod 600 /etc/systemd/system/farzad-exit.service
  systemctl daemon-reload; systemctl enable -q farzad-exit; systemctl restart farzad-exit
  echo "Add this line in the main panel > Advanced: socks5://$u:PASSWORD@THIS_SERVER_IP:$port"
}
tunnel() {
  cat <<EOF
BackPack tunnel (third-party script by AminMGMT). Run on the IRAN server: Setup Iran.
Values: Reverse, transport TCP, tunnel port 2026, forwarded ports $UDP_PORT,$TCP_PORT,1196-1999, UDP yes, Turbo.
Then on this server paste the setup link BackPack gives you.
After it works: web panel > Settings > extra IPs > add the Iran IP.
EOF
  local y; read -rp "Run the BackPack installer on THIS server now? (y/N): " y
  [ "$y" = y ] && bash <(curl -fsSL https://raw.githubusercontent.com/AminMGMT/BackPack/main/install.sh)
}

while true; do
  load
  cat <<EOF

:: Farzad Panel (panel: $(systemctl is-active farzad-panel))
 1) Show panel address and username     10) Show log
 2) Change username and password        11) Update
 3) Change panel port                   12) Backup
 4) Change panel path                   13) Restore
 5) Domain + certificate                14) Uninstall
 6) Change server IP                    15) Users
 7) Two-factor sign-in on/off           16) Node link
 8) Restart                             17) Tunnel (BackPack)
 9) Stop                                18) Enable VLESS
 19) Make this server a SOCKS5 exit
 0) Exit
@last_circle_king | @AMIRREZAPINGX @FARZAD_KM12345
EOF
  read -rp "Enter a number (default=0): " o || exit 0
  case "${o:-0}" in
    1) $PY url; $PY whoami ;;
    2) account ;;
    3) panel_port ;;
    4) panel_path ;;
    5) domain ;;
    6) server_ip ;;
    7) $PY totp; systemctl restart farzad-panel ;;
    8) restart_all ;;
    9) stop_all ;;
    10) journalctl -u openvpn-server@farzad-udp -u openvpn-server@farzad-tcp -u farzad-panel -n 50 --no-pager ;;
    11) update ;;
    12) backup ;;
    13) restore ;;
    14) uninstall ;;
    15) users_menu ;;
    16) $PY nodelink; echo "Paste it in the MAIN panel > Nodes. It gives full user control: keep it private." ;;
    17) tunnel ;;
    18) enable_vless ;;
    19) exit_server ;;
    0) exit 0 ;;
  esac
done
FARZAD_EOF
chmod 755 /usr/local/bin/farzad
echo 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 | base64 -d > /usr/local/share/farzad/icons/gram.png
chmod 644 /usr/local/share/farzad/icons/gram.png
echo iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAMAAAC5zwKfAAABgFBMVEXXWGpfmZPhlp/dFSnfMUup19OjHy4jXFwDHyvi1thFjHkBIi0DHSiVoqcvoKIDIi2nV2URanDjcocDF1R6w8ufyrp0wZxcqKVYWWJbeYaGvcbmtsMIMkanMEYtfIJopKZap6igrawXXWUA//8NOUkEN0hhYWH///8lbHNWNUKY17V//3+d5ucTkX01jIp+BQdXZ5dXt8G0eIudpaH/AAAPaqQxi4h///+qVVWeSWKKtKuTw7cAAP8IQDkqfIA/cII7ko0A/wBVAFVLbnpSdYJfeo5/qtRV/6qqVaqsfpCRtv+FvsX/AP//VaoAAAASlpMBGyn5/Pwylo9JmYsFNjVRppGu19GPxrUDJDBtt6+QyMpRp6tqt5U6iHXN6OYRi4aPBQ8wd3R0uMSIu7BEdnMxiYYIQzoRVlQNSkZYtKqtBA0INEfSAw52w7AaZWtnqa82maJlqZTJ49vW8/I3oZnWCSXqFjE9knxHm6lUqqkOiH0WmqDnCiYwa23tprAAVVUrLcmUAAAAgHRSTlP+9//+/v799hb+/l7g/P2g/g7/Df/1/xb6+P//5fz2XqMLXwFYqQIBnP4QAhD/ZP8K//9YAQUXAgNxpb0Bx3GosAEDlFClBgMDtAeXAQMA//7+/v7+/v7//f7//v/+/v/+/v/+/v7+/f7+//3//v7+/////v/////8A/////3/Az/7eEoAAAnHSURBVHjaldmJW9rKFgDwycISFETcF1qtbW17u9zb3uW9e9++r0EmJpBEQDYFhCICLlTxX39nloQkQtt3vk+rpfx65pzJTDIgdVbc38O314tPnz7b3s6zmF+Ym4sukReXZr4NzeLga5FYDsbiIH8AavQzJJrFgdaI3N2V7yKRSOPwkFjwxYOaS18NAhd9EhG6ISNkGEYOwuzFQD3wxPws8iG4uA9cuVrM9ovAreRWciyOhFoj7zXpyL8M3qjqkw2rny1eKMRzuE6ns9o5ikUomXey/DK4B+m9qGaBu7ig+TFt1Q0t4i3mQvQL4HNVfRzvg1f0equrR26YR7GTA8/I5z4L7qr/+reRzSoXxQlXNY98sbqqR7ylDCaJfOV7/csFeCw9qh1NjdjhbNEDvlZfr1yQ4ZLuhkCDoN2gcaTrvSNBEKioecX56HRwV321YtDygWeBR7ph2joeQOhNs2OCCUFF3VtIn+iCP6m7E49wVs7EOOMGxrrZoSRNsncyPz1HB/wG8lspZmn5QrQbNiaeh8zgQfNIAJCOWz+cniMH929e/ZJTXK9qdbzZTUi9Keg8S216Zzj4Sv05t8I80lyriTOJaWIGC6ySUMuYb/Y4FzbiDfmQg6tXUWj5qiEbJxKZ6YF1R+z55uOcN8Nv1N1qfCV7wT3IbzDLg3DEXq/hacxB1APu7v1cjRezbDabuSbOfDZ0gYuBQbvgjfqhGo9nL1h+uc50r1QquaKuQQAZOXgwaAD393fjcSGUpZ5pdgb4UxAblWAWhqx6UJxyxQD4LawwglC8WLHA61WbwcxGgBnFLIRVcjujUVG7mw+miNQ9dQ2majxrsJXFN+DRmzcDjmWnioJvX2DgrvpYEDY2+yvE65luR96USpoXo2GO+KsDJmp3wSqSIUOCG8pFNQdXaM8c8HfUm6EARqM7clOMPUiRVBHdQIIbGxtFg+Sn95wKlmw/BK+zH2w26hKmoKYFGr2Enqt/BVDoQ397AOoO2PFhOs6UDPpLH5d4ijEq1gJzEanfbmzU1oVilXhaz6kgfztgHZsRI56iK2oFIvrbEgXwLxu12nq82IMB65rtgHVawKr7O+5aTklDdb5AFq4wHbNvz0Lqn2u12l3c6BFP0901gL6XcCQfHPLW0+ApFgpXtM9575jR4nptvXZXNYgXm4AmmyWlc9taLmXqsLX2JyKbCfiKir4Lej6KFmskw6oF094DjixeQSLB74kBrtexxeuacYpYwLSIHjKKnjAwFwAnYzSamU8ZbJvLy6bgm90c1Bq+IqIXDKz6QewM0MAjDGs3m5U52vqis0ZgBvq6soB+T8BynIManzS6e2EMQtnQKIOhxX0zYvguP4zrAOr+rqBHFOzSIV/FHNDki0GZDL1oQimLFcwKWyxl/GA57wHnOSj4QaeEBv+zaNmlkR3inXdBrU4uZ9+1coA2yhSkQ7664jUc8eukr+mmadP9ucPn9SRBADFdHzzgdoSC5XLMZKDGroySxt9uDTC+bkKfz50uTRLMDPia6IL5s3weCSTDQrlHXnNBWEws71KDPznXdmjiAUhKaAvuDejZNgwZwFgsVqD/Gcaau16PTM+lgd02NSdgiSwNcdiOuJc/gy/IsFYuQMQYiLXJv8fGZKF2Lu5JBWE9j4uimEqlUPrlPKHYkwe6jlGwUGCg7tlSRqZ7tYwG7OduyU0POISQLMuXt5KcfDlPOQIKHMRMHHg3PHeVMfq+CpZwTkzJJCRJumy32xJan2fPWkjQZoOwLFb9Owpf/zVRVCBB+ZIEmFK7jZJUnEc7XQ7WGRi4jSvZnqXQqaC2lULZbHy8NU4hedgmXrst0xwXAIwV3BSJF7hNKtWtYIIYPLQlimEZiWNFRNSDHF9S8HFXK7gpEvA8eONVsvksV/iAQzBYeZwUxaHUHsoIQa9bpI5JaMscWut2mXdFZiFNMXiz5PTG5guHAt6lKLbFsXQLw20loaBElCHFKPqbYAoT8Pyc5PjwzovMcr6V1ENb0NxbNB4OxfFQGkKC4dYYgSi9zMMWoO5UdNAgYDGyGThFxEbf5h1RRFm6vJUVSRqOx2lRTB632uktEKXwIWxS6uOKqTEQqOvrc4jEFLHkFCK+RaeLrECaw62skoIURXFrHG4BSLbRNdPUC5iHfU1JOyB6bhhL8RR4t7fDMSIpimGI4zAZNgGj5N5mp2PSbpBvNhGvz6/txCyx/h7BgG9v29AVSVbAabXC41T4GMD0gvocwd0crKF1N0USYNoznwKScLlBgm00liRRBO44OUbAHYfl8FMAVbjf5Cm6IBXtTw81+Kvz5OXwdjgctqErQyUJEBqnj1vHxy1JDi9+DzWE+7mO6RFNm8d3niQ/MR3+Br+XIT8wJUVCW8ctUj7w3rVacvjX6q/ILfEfoS1k43BFs8vECiM/sSA/JWDH30KwHgwB3UqK6F0ahkujheT0mkoy5CnqrtisVCpdErZZ+Y73m2WIE/bycohMQ0gRuiKGk44XhqWRJEjAvf01wWw2sU+sQNZgkp+aicQ5ucQh5WVrs7KppCRYsm7bCNYFMc3zSykIvfrPvvPg8xjAJlu64Nu1uVzhQcllGhbE5uamZSkKostgmKT4jnkyrN4f1H84j2Y3eztczNAUQYQ3V4JBNAgjq8CcllrHIgrz/GQkoX+q//U8PK6B1+SNGdi6bdKESECCm5ucsixydgWPGkpKJhOPcxLA6WT0++eTx1sYNBVhWz8fJEiHzar1MIhmhIpKMQvXM+PCaehGOJxen1Ofex/A/67uNG14GhwM2IxpwuQh+YS8FNFCcGjSLwrrSUS2PLK4IimcTq4vcM8B927Wdpr0mZV6Jo0qG+EkikTrF7uR/OF6Mkk2PUT25eT62bMf/hQ4xFhUbwRHNJ2Ao5FJbkXGGUIjfwiRj4D5Hm4c1iP5s8jiw2MWaIxABq3D3Qr32MkXr5wBB1jwBFQ7OTw8OfREPr99tr2kLj48CLoBUWcPwpptwllSbhKhEBl8NRYB7cT1zniAdz/tqIqK7BmzDveFHdIMmqIFXCjXK5+e0JhkN8ULHKat7cAlDbtpHULQ9K5JvZzZ1cqnjcZpw+8x8NmS7+gUqQGRrGN1GmUed3enp6cN8tXwe4fcu599IAmlfet4jx49Au0jRCRyekq9KeDT4NFu8Az2J/XHP2AOkuwoeMrBByN+5mnvZw513yac/LxgIwiebT9V/cOdcey8p/74FkTX+zhjxHNLX3swDkku/i7ieh855/Powfj9Vx/dE/LJi7tyxG0JAx1uYRY388OF39yo1Iw8zJB/uHD/f35awT/++GHxCajMa5z8lnz8ce+8Nj3+B9GScsNdeKz0AAAAAElFTkSuQmCC | base64 -d > /usr/local/share/farzad/icons/usdt-trc20.png
chmod 644 /usr/local/share/farzad/icons/usdt-trc20.png
echo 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 | base64 -d > /usr/local/share/farzad/icons/trx.png
chmod 644 /usr/local/share/farzad/icons/trx.png
echo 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 | base64 -d > /usr/local/share/farzad/icons/usdt-ton.png
chmod 644 /usr/local/share/farzad/icons/usdt-ton.png
echo iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAMAAAC5zwKfAAABgFBMVEUAAAAAAAD9/f2mpqYAAAB4eHi2traEhIQAAAAAAAAAAAAWFhbn5+cAAAAAAAAmJibX19fHx8dHR0dZWVk4ODiXl5doaGgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADOtmUuAAAAgHRSTlP+AP//0////1OuJP//dJH//////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFEQJdcAAAL6SURBVHjavZnbmqsgDIVTQUVaRfHw/o+693SAymEB9msnl63+hWSRhJRueZNiHDgZ48MoZOEFyn0pJsd6GZ/Ee0AxELRBXAaOnLLGx0vAkSpsrAYKTlXGRRVQDlRtgywDBV0yUQJOdNGmPBBsd2Pz0t/BtjNACaKhmx+bAZFLBEQ8mp/AZqcKIlXw2sbYVkE8ARHv/rDADioyBYTyY42zFQoyBkK9bC9eM5fVQ0U9Lydg0xYVboASPrg2nt3hg9IDQge+IvJrjApupMKG+yawrbBpyiqGVMhrFsprh/L5lEVALJ3fjPsEwkd0zGseOC4WONZJxlqfXSLlPHgYt3UmwibiKudFyoTYSmY1njz2knTEEzgUJDOTWeFhY64zWiQcEuXC2tlzx0rS+QHCHXfubQe0v3HgPRNMM/qlOwekvSCd6T+wkPcXOgPtEmE1uJEs5H3tAe0SoXQkibxkOvKBqlANBAEX7meFnIAu/QDpTDRk8z6jEGiXDqrBQDwnGeOqM9CeR1ANeD7v7xQDbfgzWQdKxr7jA9eCdDKSaSkFdP7Yankq9HsA3EqNBMr7KwDGD+Rti8pRCFTFRiKZ9zUEOnW3Nbw1LukR0Ko7JR2OWgWVATp1sxg3gFahpxzQ+WWLjt6UzvveZhJADRqJKUxfLOXuDn8WSkcECVYnBZECbulGQgYlYEn+bgroMmYflACvSB3pQ5UEpuTwLFIi8cxWAXQphAVl9BZLhlEN0Ca5czXwWxHXXao64BpJZ/CbpRb1awAYq1v47VyHDigC6kC0PGg4Z5RCusIXe9BwmrDcZ5TZIbD3gxg27TPqJxHQLqEPm3bjRXuOu9631rzXtcEXs9fd8ejiczRvmoouPr9aDK9htbbHVzNzeVzf4j1U4vJoNt2/A9Sp6629gF8nPnT6Am6PtF6u8ZhCIwJ3Ard2Z5XWHyozxMBjlvKYTl4cBF3g1Y2qLvAqh2nZGeLfjvs+P5D8/Mj080PdL4ydvzAY/8Lo/gt/Lrz598c/olAjJoEMsXYAAAAASUVORK5CYII= | base64 -d > /usr/local/share/farzad/icons/not.png
chmod 644 /usr/local/share/farzad/icons/not.png
# ---- files written outside python ----
cat > /usr/local/sbin/farzad-nat <<'EOF'
#!/usr/bin/env bash
. /etc/farzad/farzad.conf
PROXY=0; [ -f /etc/farzad/proxy.env ] && . /etc/farzad/proxy.env
MODE=${1:-up}
rule() { # table chain args...
  local t=$1 c=$2; shift 2
  if [ "$MODE" = up ]; then iptables -t "$t" -C "$c" "$@" 2>/dev/null || iptables -t "$t" -I "$c" "$@"
  else iptables -t "$t" -D "$c" "$@" 2>/dev/null || true; fi
}
[ "$PROXY" = 1 ] && rule filter INPUT -p tcp --dport 12345 -j DROP
for net in 10.8.0.0/24 10.9.0.0/24; do
  rule nat POSTROUTING -s "$net" -o "$NIC" -j MASQUERADE
  rule filter FORWARD -s "$net" -j ACCEPT
  rule filter FORWARD -d "$net" -m state --state RELATED,ESTABLISHED -j ACCEPT
  if [ "$PROXY" = 1 ]; then
    rule nat PREROUTING -s "$net" -p tcp ! -d 10.0.0.0/8 -j REDIRECT --to-ports 12345
    rule filter INPUT -s "$net" -p tcp --dport 12345 -j ACCEPT
    rule filter FORWARD -s "$net" -p udp --dport 443 -j REJECT
  fi
done
# per-user ports 1196-1999 go to the shared server ports
rule nat PREROUTING -i "$NIC" -p udp --dport 1196:1999 -j REDIRECT --to-ports "$UDP_PORT"
rule nat PREROUTING -i "$NIC" -p tcp --dport 1196:1999 -j REDIRECT --to-ports "$TCP_PORT"
for p in "$PANEL_PORT" "$PORTAL_PORT" ${VLESS_PORT:-}; do rule nat PREROUTING -i "$NIC" -p tcp --dport "$p" -j ACCEPT; done
rule filter INPUT -p udp --dport "$UDP_PORT" -j ACCEPT
for p in "$TCP_PORT" "$PANEL_PORT" "$PORTAL_PORT" ${VLESS_PORT:-}; do rule filter INPUT -p tcp --dport "$p" -j ACCEPT; done
EOF
cat > /usr/local/sbin/farzad-apply <<'EOF'
#!/usr/bin/env bash
# rebuild the OpenVPN server configs from farzad.conf and restart everything
set -e
. /etc/farzad/farzad.conf
NOGROUP=nogroup; getent group nogroup >/dev/null || NOGROUP=nobody
SRV=/etc/openvpn/server; PKI=/etc/farzad/easy-rsa/pki
umask 077; mkdir -p "$SRV"
CIPHERS=data-ciphers; if openvpn --version 2>/dev/null | grep -q '^OpenVPN 2\.4'; then CIPHERS=ncp-ciphers; fi
cp "$PKI/ca.crt" "$SRV/farzad-ca.crt"
cp "$PKI/issued/server.crt" "$SRV/farzad-server.crt"
cp "$PKI/private/server.key" "$SRV/farzad-server.key"
cp /etc/farzad/tc.key "$SRV/farzad-tc.key"
for spec in "udp $UDP_PORT 10.8.0.0" "tcp $TCP_PORT 10.9.0.0"; do
  set -- $spec
  cat > "$SRV/farzad-$1.conf" <<CONF
port $2
proto $1
dev farzad-$1
dev-type tun
topology subnet
server $3 255.255.255.0
ca farzad-ca.crt
cert farzad-server.crt
key farzad-server.key
dh none
ecdh-curve prime256v1
tls-crypt farzad-tc.key
crl-verify /etc/openvpn/farzad-crl.pem
remote-cert-tls client
tls-version-min 1.2
cipher AES-256-GCM
$CIPHERS AES-256-GCM
auth SHA256
client-config-dir /etc/openvpn/farzad-ccd
management /run/openvpn-server/farzad-$1.sock unix
status-version 2
status /run/openvpn-server/status-farzad-$1.log 10
push "redirect-gateway def1 bypass-dhcp"
push "dhcp-option DNS $DNS"
keepalive 10 60
user nobody
group $NOGROUP
persist-key
persist-tun
verb 3
CONF
  [ "$1" != udp ] || echo "explicit-exit-notify 1" >> "$SRV/farzad-$1.conf"
done
rm -f /etc/farzad/stopped
systemctl restart farzad-nat openvpn-server@farzad-udp openvpn-server@farzad-tcp farzad-panel
EOF
chmod 755 /usr/local/sbin/farzad-nat /usr/local/sbin/farzad-apply

unit() { cat > "/etc/systemd/system/$1.service"; chmod 644 "/etc/systemd/system/$1.service"; }
unit farzad-nat <<'EOF'
[Unit]
Description=Farzad NAT rules
After=network-online.target firewalld.service ufw.service
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/farzad-nat up
ExecStop=/usr/local/sbin/farzad-nat down

[Install]
WantedBy=multi-user.target
EOF
unit farzad-panel <<'EOF'
[Unit]
Description=Farzad web panel
After=network-online.target

[Service]
ExecStart=/usr/bin/env python3 /usr/local/lib/farzad/panel.py
Restart=always
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
unit farzad-apply <<'EOF'
[Unit]
Description=Farzad apply settings

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/farzad-apply
EOF
}

fresh_install() {
  local detected import=n pki pass
  packages
  if [ -f "$SRV/easy-rsa/pki/ca.crt" ] && [ -f "$SRV/tc.key" ]; then
    echo "Users from openvpn-install were found."
    import=$(ask "Import them and stop the old server? (y/n)" n)
    [ "$import" = y ] && systemctl disable --now openvpn-server@server
  fi
  detected=$(curl -4 -fsS --max-time 8 https://api.ipify.org || ip -4 route get 1.1.1.1 | grep -oP 'src \K\S+')
  echo
  while true; do
    ADDR=$(ask "Server address written into configs (IP or domain)" "$detected")
    [[ $ADDR =~ ^[A-Za-z0-9.-]+$ ]] && break
    echo "Invalid address."
  done
  while true; do
    DNS=$(ask "DNS for clients" 1.1.1.1)
    [[ $DNS =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] && break
  done
  UDP_PORT=$(ask_port "OpenVPN UDP port" 1194 udp)
  TCP_PORT=$(ask_port "OpenVPN TCP port" 8443 tcp)
  while true; do PANEL_PORT=$(ask_port "Web panel port" 8080 tcp); [ "$PANEL_PORT" != "$TCP_PORT" ] && break; done
  while true; do PORTAL_PORT=$(ask_port "User portal port" 8089 tcp); [ "$PORTAL_PORT" != "$TCP_PORT" ] && [ "$PORTAL_PORT" != "$PANEL_PORT" ] && break; done
  PUSER=$(ask "Panel username" admin)
  while true; do
    read -rsp "Panel password (min 8, Enter = random): " pass; echo
    [ -z "$pass" ] && pass=$(openssl rand -hex 8) && echo "Password: $pass"
    [ ${#pass} -ge 8 ] && break
  done

  echo "Creating certificates..."
  umask 077
  mkdir -p "$DIR"
  cat > "$DIR/farzad.conf" <<EOF
ADDR=$ADDR
UDP_PORT=$UDP_PORT
TCP_PORT=$TCP_PORT
PANEL_PORT=$PANEL_PORT
PORTAL_PORT=$PORTAL_PORT
DNS=$DNS
NIC=$(ip -4 route show default | awk '{print $5; exit}')
EOF
  if [ "$FAMILY" = deb ]; then pki=/usr/share/easy-rsa; else pki=/usr/share/easy-rsa/3; fi
  rm -rf "$DIR/easy-rsa"
  cp -rL "$pki" "$DIR/easy-rsa"
  cd "$DIR/easy-rsa"
  rm -f vars
  export EASYRSA_BATCH=1 EASYRSA_ALGO=ec EASYRSA_CURVE=prime256v1
  export EASYRSA_CA_EXPIRE=3650 EASYRSA_CERT_EXPIRE=3650 EASYRSA_CRL_DAYS=3650
  if [ "$import" = y ]; then
    cp -r "$SRV/easy-rsa/pki" pki
    cp "$SRV/tc.key" "$DIR/tc.key"
  else
    ./easyrsa init-pki >/dev/null
    EASYRSA_REQ_CN="Farzad CA" ./easyrsa build-ca nopass >/dev/null 2>&1
    openvpn --genkey secret "$DIR/tc.key" 2>/dev/null || openvpn --genkey --secret "$DIR/tc.key"
  fi
  [ -f pki/issued/server.crt ] || ./easyrsa build-server-full server nopass >/dev/null 2>&1
  ./easyrsa gen-crl >/dev/null 2>&1
  cd /
  install -m 644 "$DIR/easy-rsa/pki/crl.pem" /etc/openvpn/farzad-crl.pem
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$ADDR" -keyout "$DIR/panel.key" -out "$DIR/panel.crt" 2>/dev/null
  write_files
  printf '%s\n' "$pass" | python3 /usr/local/lib/farzad/panel.py setpass "$PUSER"
}

if [ "$MODE" = new ]; then
  fresh_install
else
  packages
  grep -q '^PORTAL_PORT=' "$DIR/farzad.conf" || echo "PORTAL_PORT=8089" >> "$DIR/farzad.conf"
  grep -q '^DNS=' "$DIR/farzad.conf" || echo "DNS=1.1.1.1" >> "$DIR/farzad.conf"
  write_files
fi

umask 022
echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/99-farzad.conf
sysctl -q -p /etc/sysctl.d/99-farzad.conf
. "$DIR/farzad.conf"
if systemctl is-active -q firewalld; then
  firewall-cmd -q --permanent --add-port="$UDP_PORT/udp" --add-port="$TCP_PORT/tcp" --add-port="$PANEL_PORT/tcp" --add-port="$PORTAL_PORT/tcp"
  firewall-cmd -q --permanent --add-masquerade
  firewall-cmd -q --reload
fi
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow "$UDP_PORT/udp" >/dev/null
  for p in "$TCP_PORT" "$PANEL_PORT" "$PORTAL_PORT"; do ufw allow "$p/tcp" >/dev/null; done
fi
if command -v semanage >/dev/null; then
  for x in "udp $UDP_PORT" "tcp $TCP_PORT"; do
    set -- $x
    semanage port -a -t openvpn_port_t -p "$1" "$2" 2>/dev/null || semanage port -m -t openvpn_port_t -p "$1" "$2" 2>/dev/null || true
  done
fi

systemctl daemon-reload
systemctl enable -q farzad-nat farzad-panel openvpn-server@farzad-udp openvpn-server@farzad-tcp
/usr/local/sbin/farzad-apply

echo
echo "Farzad is ready. Settings menu: farzad"
python3 /usr/local/lib/farzad/panel.py url
python3 /usr/local/lib/farzad/panel.py whoami
echo "The browser warns about the self-signed certificate: choose Continue."
