const required = ['ADMIN_PASSWORD', 'ADMIN_EMAIL', 'SESSION_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'PAYSTACK_SECRET_KEY', 'PUBLIC_BASE_URL'];
const optional = ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'ALLOWED_ORIGINS', 'RESERVATION_MINUTES'];

const missing = required.filter((k) => !process.env[k]);
const missingOptional = optional.filter((k) => !process.env[k]);

for (const k of required) console.log(`${k}=${process.env[k] ? '[set]' : '[missing]'}`);
for (const k of optional) console.log(`${k}=${process.env[k] ? '[set]' : '[optional missing]'}`);

if (missing.length) {
  console.error(`\nMissing required env vars: ${missing.join(', ')}`);
  process.exit(1);
}
if (missingOptional.length) {
  console.log(`\nOptional env vars not set: ${missingOptional.join(', ')}`);
}
console.log('\nEnv check passed.');
