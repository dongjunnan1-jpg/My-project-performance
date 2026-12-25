#!/usr/bin/env python3
"""从当前订阅地址重建 Shadowrocket 的节点列表（修复「本地节点过期全部连不上」）。

背景（2026-12-25 实测）：
  订阅服务会把节点整批换 IP/协议，而 Shadowrocket 本地 ServerManager 还留着旧节点，
  表现为：1082 端口在听、百度 200、但 CONNECT 全部 503/000，重启隧道也没用。
  判断：直连（VPN 关掉时）curl 订阅 URL 返回 200，把订阅里的 host:port 与
  ServerManager 对比，基本没有交集 ⇒ 就是订阅过期。

用法：
  python3 scripts/shadowrocket-sub-refresh.py            # 只预览：打印旧/新节点对比
  python3 scripts/shadowrocket-sub-refresh.py --apply    # 备份 → 停 App → 写回 → 重启 App

说明：
  - 只处理 anytls:// 节点（当前订阅全部是 AnyTLS）；原始 ServerManager 与 group plist
    都会备份到 /tmp/sr-backup-<时间戳>/，出错可原样拷回。
  - 需要 VPN 先断开（或走直连），因为订阅地址在 VPN 坏掉时通常直连可达。
"""
import base64
import os
import plistlib
import shutil
import subprocess
import sys
import time
import urllib.parse
import uuid
from pathlib import Path

GROUP = Path.home() / "Library/Group Containers/group.com.liguangming.Shadowrocket"
SERVER_MANAGER = GROUP / "ServerManager"
PREFS = GROUP / "Library/Preferences/group.com.liguangming.Shadowrocket"
PREFS_PLIST = GROUP / "Library/Preferences/group.com.liguangming.Shadowrocket.plist"
SRV_UUID = "801F06A2-5D3D-4585-BC28-26B42860C441"  # Shadowrocket VPN 服务（scutil --nc list）

FLAG_MAP = {"香港": "HK", "新加坡": "SG", "日本": "JP", "美国": "US",
            "台湾": "TW", "法国": "FR", "英国": "GB", "德国": "DE"}


def rv(objs, v, depth=0):
    while isinstance(v, plistlib.UID) and depth < 8:
        v = objs[v.data]
        depth += 1
    return v


def load_nodes():
    a = plistlib.load(open(SERVER_MANAGER, "rb"))
    objs = a["$objects"]
    root = objs[a["$top"]["root"].data]
    nodes, sub_entry = [], None
    for uid in root["NS.objects"]:
        o = objs[uid.data]
        if not isinstance(o, dict):
            continue
        typ = rv(objs, o.get("type"))
        if typ == "Subscribe":
            sub_entry = (uid, rv(objs, o.get("host")))
            continue
        nodes.append({"title": rv(objs, o.get("title")), "type": typ,
                      "host": rv(objs, o.get("host")), "port": rv(objs, o.get("port"))})
    return a, sub_entry, nodes


def fetch_sub(url):
    out = subprocess.run(
        ["curl", "-s", "--noproxy", "*", "--max-time", "20", "-H", "User-Agent: Shadowrocket/2.2.60", url],
        capture_output=True, text=True)
    raw = out.stdout.strip()
    txt = base64.b64decode(raw).decode("utf-8", "ignore")
    return [l for l in txt.splitlines() if l.strip()]


def main():
    apply = "--apply" in sys.argv
    a, sub_entry, old_nodes = load_nodes()
    if not sub_entry:
        print("找不到 Subscribe 条目"); return 1
    sub_url = sub_entry[1]
    lines = fetch_sub(sub_url)
    print("订阅:", lines[0][:100])
    new_nodes = []
    for line in lines[1:]:
        u = urllib.parse.urlparse(line)
        if u.scheme != "anytls":
            continue
        q = urllib.parse.parse_qs(u.query)
        new_nodes.append({
            "name": urllib.parse.unquote(u.fragment), "host": u.hostname, "port": str(u.port),
            "password": u.username or "", "peer": q.get("sni", [u.hostname])[0],
            "insecure": int(q.get("insecure", ["0"])[0] or 0),
        })
    old_set = {(n["host"], str(n["port"])) for n in old_nodes}
    new_set = {(n["host"], n["port"]) for n in new_nodes}
    print(f"旧节点 {len(old_nodes)} 个，订阅节点 {len(new_nodes)} 个，重合 {len(old_set & new_set)} 个")
    if not apply:
        print("（预览模式：加 --apply 才会写回 Shadowrocket）")
        return 0

    objs = list(a["$objects"])
    UID = plistlib.UID
    I_FALSE, I_ZERO, I_ONE = 4, 5, 7
    I_DATA, I_CLS_MSTR, I_CLS_DATE = 12, 15, 19
    I_DLW, I_ANYTLS, I_PING, I_NONE = 21, 23, 24, 29

    def add(obj):
        objs.append(obj)
        return UID(len(objs) - 1)

    now = time.time()
    new_uids = []
    for n in new_nodes:
        flag = next((code for prefix, code in FLAG_MAP.items() if n["name"].startswith(prefix)), "")
        w = add(int(now)); t = add(n["name"]); h = add(n["host"]); p = add(n["port"])
        pw_i = add(n["password"])
        uid_obj = add({"$class": UID(I_CLS_MSTR), "NS.string": str(uuid.uuid4()).upper()})
        peer_i = add(n["peer"]); flag_i = add(flag); ins_i = add(n["insecure"])
        upd_i = add({"NS.time": now, "$class": UID(I_CLS_DATE)})
        node = {
            "weight": w, "allowInsecure": ins_i, "title": t, "h2": UID(I_FALSE), "host": h,
            "padding": UID(I_FALSE), "udp": UID(I_ONE), "ota": UID(I_FALSE), "tfo": UID(I_FALSE),
            "$class": UID(I_DLW), "uuid": uid_obj, "obfs": UID(I_NONE), "flag": flag_i,
            "updated": upd_i, "type": UID(I_ANYTLS), "mux": UID(I_FALSE), "tls": UID(I_FALSE),
            "uot": UID(I_ZERO), "fails": UID(I_ZERO), "port": p, "xtls": UID(I_ZERO),
            "proto": UID(I_NONE), "folded": UID(I_FALSE), "peer": peer_i, "password": pw_i,
            "data": UID(I_DATA), "ping": UID(I_PING),
        }
        new_uids.append(add(node))

    # 找到同名节点的新 UUID 作为选中节点
    root = objs[a["$top"]["root"].data]
    selected_name = None
    try:
        prefs = plistlib.load(open(PREFS_PLIST, "rb"))
        selected_name = prefs.get("group.com.liguangming.SelectedServerName")
    except Exception:
        pass
    root_new = dict(root)
    root_new["NS.objects"] = [sub_entry[0]] + new_uids
    objs.append(root_new)
    a["$top"]["root"] = UID(len(objs) - 1)
    a["$objects"] = objs

    ts = time.strftime("%Y%m%d-%H%M%S")
    bdir = Path(f"/tmp/sr-backup-{ts}")
    bdir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SERVER_MANAGER, bdir / "ServerManager")
    shutil.copy2(PREFS_PLIST, bdir / "group.com.liguangming.Shadowrocket.plist")
    print("已备份到", bdir)

    subprocess.run(["pkill", "-f", "/Applications/Shadowrocket.app/Contents/MacOS/Shadowrocket"])
    time.sleep(2)
    plistlib.dump(a, open(SERVER_MANAGER, "wb"), fmt=plistlib.FMT_BINARY, sort_keys=False)

    # 选中节点 UUID 跟着换：优先同名，否则选第一个非状态节点
    pick = None
    for uid in new_uids:
        o = objs[uid.data]
        if selected_name and objs[o["title"].data] == selected_name:
            pick = o; break
    if pick is None:
        pick = objs[new_uids[3].data]
    new_name = objs[pick["title"].data]
    new_uuid = objs[pick["uuid"].data]["NS.string"]
    subprocess.run(["defaults", "write", str(PREFS), "group.com.liguangming.SelectedServerName", "-string", new_name])
    subprocess.run(["defaults", "write", str(PREFS), "group.com.liguangming.SelectedServerUUID", "-string", new_uuid])
    subprocess.run(["defaults", "write", str(PREFS), "DLWSubscribeUpdateDate", "-date",
                    time.strftime("%Y-%m-%d %H:%M:%S +0000", time.gmtime())])
    print(f"选中节点: {new_name} ({new_uuid})")
    subprocess.run(["open", "-a", "Shadowrocket"])
    time.sleep(6)
    subprocess.run(["scutil", "--nc", "start", SRV_UUID])
    print("已重启 App 并拉起 VPN，等 10 秒后测：curl -x http://127.0.0.1:1082 https://api.github.com/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
