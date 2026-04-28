// Example: Admin actions with authentication
async callNext(serviceId: string): Promise<{ success: boolean; nextItem?: QueueItem }> {
  // Ensure user is authenticated and is admin
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    throw new Error('Authentication required');
  }

  // Check if user is admin (this will be enforced by RLS, but good to check client-side too)
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (profileError || profile?.role !== 'admin') {
    throw new Error('Admin access required');
  }

  // Get the next waiting item
  const { data: nextItems, error: fetchError } = await supabase
    .from('queue_items')
    .select('*')
    .eq('service_id', serviceId)
    .eq('status', 'waiting')
    .order('position', { ascending: true })
    .limit(1);

  if (fetchError || !nextItems || nextItems.length === 0) {
    return { success: false };
  }

  const nextItem = nextItems[0];

  // Mark any currently serving item as completed
  await supabase
    .from('queue_items')
    .update({
      status: 'completed',
      completed_at: new Date().toISOString()
    })
    .eq('service_id', serviceId)
    .eq('status', 'serving');

  // Mark the next item as serving
  const { data: updatedItem, error: updateError } = await supabase
    .from('queue_items')
    .update({
      status: 'serving',
      served_at: new Date().toISOString()
    })
    .eq('id', nextItem.id)
    .select()
    .single();

  if (updateError) throw updateError;

  return {
    success: true,
    nextItem: updatedItem
  };
}