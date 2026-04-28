import { supabase } from './supabase';

export interface AdminStats {
  totalQueues: number;
  totalServed: number;
  averageWaitTime: number;
  peakHour: string;
}

export interface Service {
  id: string;
  name: string;
  icon: string;
  color: string;
  bgColor: string;
  estimated_wait_time_minutes?: number;
  prefix?: string;
  queueLength: number;
  averageWaitTime: number;
}

export interface JoinQueueResponse {
  success: boolean;
  token: string;
  position: number;
  estimatedWaitTime: number;
}

export interface TokenStatus {
  id: string;
  token: string;
  serviceId: string;
  serviceName: string;
  timestamp: string;
  status: 'waiting' | 'serving' | 'completed' | 'skipped';
  estimatedWaitTime: number;
  position: number;
}

export interface QueueStats {
  serviceId: string;
  queueLength: number;
  averageWaitTime: number;
  currentServing?: string;
}

export interface QueueItem {
  id: string;
  token_number: string;
  service_id: string;
  serviceName?: string;
  created_at: string;
  status: 'waiting' | 'serving' | 'completed' | 'skipped';
  estimated_wait_time: number;
  position: number;
  token?: string; // For backwards compatibility
  timestamp?: string; // For backwards compatibility
  estimatedWaitTime?: number; // For backwards compatibility
  serviceId?: string; // For backwards compatibility
}

class ApiService {
  async getServices(): Promise<Service[]> {
    console.log('API: Fetching services...');
    const servicesPromise = supabase.from('services').select('*');
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Services fetch timeout')), 10000));
    const { data, error } = await Promise.race([servicesPromise, timeoutPromise]) as any;
    if (error) {
      console.error('API: Error fetching services:', error);
      throw error;
    }
    console.log('API: Services fetched:', data?.length);
    
    // For each service, get its active queue length
    const servicesWithQueue = await Promise.all(
      data.map(async (service: any) => {
        console.log('API: Fetching queue count for service:', service.id);
        const countPromise = supabase
          .from('queue_items')
          .select('*', { count: 'exact', head: true })
          .eq('service_id', service.id)
          .eq('status', 'waiting');
        const countTimeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Queue count timeout')), 5000));
        const { count, error: countError } = await Promise.race([countPromise, countTimeout]) as any;
          
        if (countError) {
          console.error('API: Error fetching queue count for service:', service.id, countError);
          throw countError;
        }

        return {
          ...service,
          bgColor: service.bg_color,
          queueLength: count || 0,
          averageWaitTime: service.estimated_wait_time_minutes || 5,
        };
      })
    );

    console.log('API: Services with queue data:', servicesWithQueue.length);
    return servicesWithQueue;
  }

  async joinQueue(serviceId: string, customerName?: string): Promise<JoinQueueResponse> {
    // Generate a unique session ID for this browser session
    let sessionId = localStorage.getItem('queueSessionId');
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      localStorage.setItem('queueSessionId', sessionId);
    }

    // Insert new queue item (trigger handles token generation and position)
    const { data: newItem, error: insertError } = await supabase
      .from('queue_items')
      .insert({
        service_id: serviceId,
        customer_name: customerName || null,
        session_id: sessionId,
        // token_number, position, estimated_wait_time set by trigger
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

  async getTokenStatus(token: string): Promise<TokenStatus> {
    const { data, error } = await supabase
      .from('queue_items')
      .select('*, services(name)')
      .eq('token_number', token)
      .single();

    if (error) throw error;

    // Calculate current position among waiting items
    let currentPosition = data.position;
    if (data.status === 'waiting') {
      const { count } = await supabase
        .from('queue_items')
        .select('*', { count: 'exact', head: true })
        .eq('service_id', data.service_id)
        .eq('status', 'waiting')
        .lt('created_at', data.created_at);
      
      currentPosition = (count || 0) + 1;
    } else {
      currentPosition = 0;
    }

    return {
      id: data.id,
      token: data.token_number,
      serviceId: data.service_id,
      serviceName: data.services.name,
      timestamp: data.created_at,
      status: data.status,
      estimatedWaitTime: data.estimated_wait_time,
      position: currentPosition,
    };
  }

  // Admin API methods
  async getAdminStats(): Promise<AdminStats> {
    const { count: waiting, error: err1 } = await supabase
      .from('queue_items')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'waiting');

    const { count: served, error: err2 } = await supabase
      .from('queue_items')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'completed');

    if (err1 || err2) throw new Error('Failed to fetch admin stats');

    return {
      totalQueues: waiting || 0,
      totalServed: served || 0,
      averageWaitTime: 12, // mock value
      peakHour: '10:00 AM - 11:00 AM', // mock value
    };
  }

  async getAllQueueStats(): Promise<QueueStats[]> {
    const services = await this.getServices();
    
    const stats = await Promise.all(
      services.map(async (service) => {
        const { data: currentServing } = await supabase
          .from('queue_items')
          .select('token_number')
          .eq('service_id', service.id)
          .eq('status', 'serving')
          .order('served_at', { ascending: false })
          .limit(1)
          .single();

        return {
          serviceId: service.id,
          queueLength: service.queueLength || 0,
          averageWaitTime: service.averageWaitTime || 5,
          currentServing: currentServing?.token_number,
        };
      })
    );
    
    return stats;
  }

  async getQueueItems(serviceId: string): Promise<QueueItem[]> {
    const { data, error } = await supabase
      .from('queue_items')
      .select('*, services(name)')
      .eq('service_id', serviceId)
      .in('status', ['waiting', 'serving'])
      .order('created_at', { ascending: true });

    if (error) throw error;

    return data.map((item: any) => ({
      id: item.id,
      token: item.token_number,
      token_number: item.token_number,
      serviceId: item.service_id,
      service_id: item.service_id,
      serviceName: item.services.name,
      timestamp: item.created_at,
      created_at: item.created_at,
      status: item.status,
      estimatedWaitTime: item.estimated_wait_time,
      estimated_wait_time: item.estimated_wait_time,
      position: item.position,
    }));
  }

  async callNext(serviceId: string): Promise<{ success: boolean; nextItem?: QueueItem }> {
    // 1. Get the next waiting item
    const { data: nextItems, error: fetchError } = await supabase
      .from('queue_items')
      .select('*')
      .eq('service_id', serviceId)
      .eq('status', 'waiting')
      .order('created_at', { ascending: true })
      .limit(1);

    if (fetchError || !nextItems || nextItems.length === 0) {
      return { success: false };
    }

    const nextItem = nextItems[0];

    // 2. Mark any currently serving item as completed
    await supabase
      .from('queue_items')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('service_id', serviceId)
      .eq('status', 'serving');

    // 3. Mark the next item as serving
    const { data: updatedItem, error: updateError } = await supabase
      .from('queue_items')
      .update({ status: 'serving', served_at: new Date().toISOString() })
      .eq('id', nextItem.id)
      .select()
      .single();

    if (updateError) throw updateError;

    return {
      success: true,
      nextItem: {
        ...updatedItem,
        token: updatedItem.token_number,
      } as any,
    };
  }

  async completeService(serviceId: string): Promise<{ success: boolean }> {
    const { error } = await supabase
      .from('queue_items')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('service_id', serviceId)
      .eq('status', 'serving');

    if (error) throw error;
    return { success: true };
  }

  async skipToken(serviceId: string): Promise<{ success: boolean }> {
    const { error } = await supabase
      .from('queue_items')
      .update({ status: 'skipped', completed_at: new Date().toISOString() })
      .eq('service_id', serviceId)
      .eq('status', 'serving');

    if (error) throw error;
    return { success: true };
  }

  async setEstimatedWaitTime(serviceId: string, minutes: number): Promise<{ success: boolean; overallWaitTime: number }> {
    const { error } = await supabase
      .from('services')
      .update({ estimated_wait_time_minutes: minutes })
      .eq('id', serviceId);

    if (error) throw error;
    return { success: true, overallWaitTime: minutes };
  }

  async getEstimatedWaitTime(serviceId: string): Promise<{ serviceId: string; overallWaitTime: number }> {
    const { data, error } = await supabase
      .from('services')
      .select('estimated_wait_time_minutes')
      .eq('id', serviceId)
      .single();

    if (error) throw error;
    return { serviceId, overallWaitTime: data.estimated_wait_time_minutes || 5 };
  }
}

export default new ApiService();