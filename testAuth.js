require('dotenv').config({ path: '.env.local' });
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);

async function runTest() {
  const email = `testadmin_${Date.now()}@example.com`;
  const password = 'password123';

  console.log(`1. Signing up user: ${email}...`);
  const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
    email,
    password,
  });

  if (signUpError) {
    console.error('Signup Error:', signUpError);
    return;
  }

  console.log('User signed up successfully. User ID:', signUpData.user.id);
  
  if (signUpData.session) {
    console.log('Session returned. Confirm email is OFF.');
  } else {
    console.log('No session returned. Confirm email is likely ON.');
  }

  console.log('2. Waiting a moment for trigger to commit...');
  await new Promise(resolve => setTimeout(resolve, 2000));

  console.log('3. Checking profiles table...');
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', signUpData.user.id)
    .single();

  if (profileError) {
    console.error('Profile Fetch Error (This might be due to RLS or missing trigger):', profileError);
  } else {
    console.log('Profile found:', profile);
  }

  console.log('4. Attempting to get Admin Stats (should fail if not admin)...');
  const { count, error: statsError } = await supabase
    .from('queue_items')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'waiting');
    
  if (statsError) {
    console.error('Stats Error:', statsError);
  } else {
    console.log('Stats successful! Waiting count:', count);
  }

  console.log('Done testing.');
}

runTest();
