# Roughdraft Mobile Phase 5 Service Deployment Runbook

This runbook documents the deployment, configuration, and verification of the always-on Roughdraft service on `squawk` (`192.168.2.70`).

## 1. Architectural Boundary

- **Production Host**: `squawk` (`192.168.2.70`), user `guid`.
- **Worker / Development Host**: `serval` (`192.168.1.100`).
- **Network Boundaries**: Direct private LAN (`192.168.2.0/24`) and router-level Tailscale subnet routing. Zero public Internet exposure. Zero intermediary proxies in the request path.
- **Transport**: Plain HTTP (`http://192.168.2.70:4317/`). PWA standalone installation is deferred beyond Phase 6.

## 2. Host Prerequisites on `squawk`

1. Node.js runtime (>= 20.x LTS) at `/usr/bin/node`.
2. Built Roughdraft assets in `/home/guid/projects/roughdraft`:
   - `packages/server/dist/child.js`
   - `packages/app/dist/`
3. Permitted vault directories present:
   - `/home/guid/CoS_brain/projects`
   - `/home/guid/CoS_brain/work`

## 3. Deployment Procedure

### Task 1: Environment File Setup

```bash
# On squawk:
sudo mkdir -p /etc/roughdraft
sudo chown root:guid /etc/roughdraft
sudo chmod 0750 /etc/roughdraft

# Generate a 32-byte secret token and write configuration
TOKEN=$(openssl rand -hex 32)
sudo bash -c "cat <<EOF > /etc/roughdraft/roughdraft.env
ROUGHDRAFT_BIND_HOST=192.168.2.70,127.0.0.1
ROUGHDRAFT_PORT=4317
ROUGHDRAFT_TOKEN=\${TOKEN}
ROUGHDRAFT_VAULT_ROOT=/home/guid/CoS_brain/projects,/home/guid/CoS_brain/work
NODE_ENV=production
EOF"

sudo chown guid:guid /etc/roughdraft/roughdraft.env
sudo chmod 0600 /etc/roughdraft/roughdraft.env
```

Verify permissions:
```bash
ls -la /etc/roughdraft/roughdraft.env
# Expected: -rw------- 1 guid guid
```

### Task 2: Systemd Unit Installation

Copy the repository service template to systemd:
```bash
sudo cp deploy/systemd/roughdraft.service /etc/systemd/system/roughdraft.service
sudo systemctl daemon-reload
sudo systemctl enable roughdraft.service
sudo systemctl start roughdraft.service
```

Verify service status:
```bash
sudo systemctl status roughdraft.service --no-pager
```

### Task 3: Local Service & Security Verification

Confirm listening ports:
```bash
ss -tulpn | grep 4317
# Expected: 192.168.2.70:4317 and 127.0.0.1:4317
```

Confirm unauthenticated access rejection:
```bash
curl -s -o /dev/null -w "%{http_code}\n" http://192.168.2.70:4317/api/status
# Expected: 401
```

Confirm authenticated access acceptance:
```bash
TOKEN=$(grep ROUGHDRAFT_TOKEN /etc/roughdraft/roughdraft.env | cut -d= -f2)
curl -s -H "Authorization: Bearer $TOKEN" http://192.168.2.70:4317/api/status | jq .
# Expected: HTTP 200 with status JSON payload
```

Confirm vault traversal rejection:
```bash
curl -s -w "%{http_code}\n" -H "Authorization: Bearer $TOKEN" \
  "http://192.168.2.70:4317/api/markdown-file?projectPath=/etc&path=passwd"
# Expected: 403 Forbidden
```

### Task 4: Rollback Procedure

If service issues occur on `squawk`:
```bash
sudo systemctl stop roughdraft.service
sudo systemctl disable roughdraft.service
sudo rm -f /etc/systemd/system/roughdraft.service
sudo systemctl daemon-reload
```
