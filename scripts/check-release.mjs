const origin = process.argv[2];
if (!origin?.startsWith('https://')) throw new Error('Provide the HTTPS application URL');
let ready = false;
for (let i=0;i<24;i++) {
  try { const response = await fetch(origin+'/api/health', { signal: AbortSignal.timeout(5000) }); if (response.ok) { ready=true; break; } } catch {}
  await new Promise(resolve=>setTimeout(resolve,5000));
}
if (!ready) throw new Error('Health check failed. Roll back to the prior immutable image.');
const login = await fetch(origin+'/login');
const logo = await fetch(origin+'/branding/rave-logo.png');
if (!login.ok || !logo.ok) throw new Error('Login or brand asset failed');
console.log('Release health and public assets verified; staff sign-in smoke test remains required.');
