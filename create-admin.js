// One-off script to create an admin account.
// Usage: node create-admin.js <username> <password>
require('dotenv').config();
const bcrypt = require('bcryptjs');
const supabase = require('./config/supabase');

async function main() {
  const [username, password] = process.argv.slice(2);
  if (!username || !password) {
    console.log('Usage: node create-admin.js <username> <password>');
    process.exit(1);
  }
  const password_hash = await bcrypt.hash(password, 10);
  const { data, error } = await supabase
    .from('admins')
    .insert([{ username, password_hash }])
    .select();

  if (error) {
    console.error('Failed to create admin:', error.message);
    process.exit(1);
  }
  console.log('Admin created:', data[0].username);
  process.exit(0);
}

main();
