// Fills an empty app with the examples from the design, so you can try it out.
// Usage: node scripts/seed.mjs http://localhost:3000 you@example.com 'your password'
// The email and password of an account you made; leave them out with AUTH_MODE=dev.
const [base = 'http://localhost:3000', email, password] = process.argv.slice(2);

let cookie = '';
if (email) {
  const res = await fetch(base + '/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Could not sign in (${res.status}). Is the account activated?`);
  cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

async function call(method, path, body, device = 'Work laptop') {
  const res = await fetch(base + path, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'X-Device-Name': encodeURIComponent(device) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

const work = await call('POST', '/api/folders', { name: 'Work' });
const infra = await call('POST', '/api/folders', { name: 'Infra', parentId: work.id });
const queries = await call('POST', '/api/folders', { name: 'Queries', parentId: work.id });
const lab = await call('POST', '/api/folders', { name: 'Home lab' });
await call('POST', '/api/folders', { name: 'Personal' });

const b = (language, code, filename = '') => ({ id: Math.random().toString(36).slice(2, 10), language, filename, code });

await call('POST', '/api/items', {
  type: 'note',
  title: 'Home lab ideas',
  folderId: lab.id,
  tags: ['ideas'],
  body: 'Cloudflare Tunnel on the VM, then Caddy in front of the apps.\n\n- [x] Buy the mini PC\n- [ ] Move the notes app there\n- [ ] Nightly backups to R2',
}, 'Home PC');

await call('POST', '/api/items', {
  type: 'snippet',
  title: 'Python: retry decorator',
  tags: ['python', 'utils'],
  body: 'Retries a flaky call (network, API) a few times before giving up.',
  blocks: [
    b('Python', 'import time\nfrom functools import wraps\n\ndef retry(times=3, delay=1.0):\n    def decorator(fn):\n        @wraps(fn)\n        def wrapper(*args, **kwargs):\n            for attempt in range(times):\n                try:\n                    return fn(*args, **kwargs)\n                except Exception:\n                    if attempt == times - 1:\n                        raise\n                    time.sleep(delay)\n        return wrapper\n    return decorator', 'retry.py'),
  ],
}, 'Home PC');

await call('POST', '/api/items', {
  type: 'snippet',
  title: 'kubectl contexts',
  folderId: infra.id,
  tags: ['k8s', 'bash'],
  blocks: [b('Shell', '# Switch cluster\nkubectl config get-contexts\nkubectl config use-context staging\n\n# Pods that keep restarting\nkubectl get pods -A \\\n  --field-selector=status.phase!=Running')],
});

await call('POST', '/api/items', {
  type: 'note',
  title: 'Migration plan, auth service',
  folderId: work.id,
  tags: ['work', 'k8s'],
  body:
    'Move the auth service to the new cluster before the end of the sprint. Keep the old pods running until the new ones pass the smoke tests.\n\n## Before we start\n\n- [x] Back up the users table\n- [x] Copy the secrets to the new namespace\n- [ ] Lower the DNS TTL to 60 s, one day before\n\n## Steps\n\n1. Deploy with `kubectl apply -k overlays/new` and wait for all pods to be ready.\n2. Run the smoke tests against the new ingress.\n3. Switch DNS. Watch error rates for 30 minutes.\n4. Scale the old deployment to zero, delete it after a week.\n\n> Rollback: point DNS back to the old ingress.',
});

await call('POST', '/api/items', {
  type: 'snippet',
  title: 'Postgres: slow queries',
  folderId: queries.id,
  tags: ['sql', 'postgres'],
  body: 'Top 10 slowest queries by average time. Needs the `pg_stat_statements` extension.',
  blocks: [b('SQL', '-- Top 10 slowest queries\nSELECT query,\n       calls,\n       round(mean_exec_time) AS avg_ms\nFROM pg_stat_statements\nORDER BY mean_exec_time DESC\nLIMIT 10;')],
}, 'Home PC');

const docker = await call('POST', '/api/items', {
  type: 'snippet',
  title: 'Docker cleanup',
  folderId: infra.id,
  tags: ['docker', 'bash'],
  body: 'Free disk space on the build VM. Run the first block once a week. The second one only when the disk is really full: it removes **all** unused images and volumes.',
  blocks: [
    b('Shell', '# See what is using space\ndocker system df\n\n# Remove stopped containers and dangling images\ndocker container prune -f\ndocker image prune -f', 'weekly.sh'),
    b('Shell', '# Removes ALL unused images, networks and volumes\ndocker system prune -af --volumes', 'full-cleanup'),
  ],
});
await call('PATCH', `/api/items/${docker.id}`, { pinned: true });

const old = await call('POST', '/api/items', { type: 'snippet', title: 'Old nginx config', folderId: lab.id, blocks: [b('Nginx', 'server {\n    listen 80;\n}')] });
await call('DELETE', `/api/items/${old.id}`);

console.log('Seeded', base);
