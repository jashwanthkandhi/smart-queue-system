// Example: Updated joinQueue function for anonymous customers
async joinQueue(serviceId: string, customerName?: string): Promise<JoinQueueResponse> {
  // Generate a unique session ID for this browser session
  let sessionId = localStorage.getItem('queueSessionId');
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    localStorage.setItem('queueSessionId', sessionId);
  }

  // Insert new queue item (trigger will handle token generation and position)
  const { data: newItem, error: insertError } = await supabase
    .from('queue_items')
    .insert({
      service_id: serviceId,
      customer_name: customerName || null,
      session_id: sessionId,
      // token_number, position, estimated_wait_time will be set by trigger
    })
    .select(`
      id,
      token_number,
      position,
      estimated_wait_time,
      created_at
    `)
    .single();

  if (insertError) {
    // Handle unique constraint violation (already have active token)
    if (insertError.code === '23505') { // unique_violation
      throw new Error('You already have an active token in the queue');
    }
    throw insertError;
  }

  return {
    success: true,
    token: newItem.token_number,
    position: newItem.position,
    estimatedWaitTime: newItem.estimated_wait_time,
  };
}