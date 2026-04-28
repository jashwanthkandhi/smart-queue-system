# Best Practices for Avoiding Abuse in Anonymous Queue System

## 1. Frontend Protection (Client-Side)
- **Session Management**: Use `crypto.randomUUID()` for session IDs stored in localStorage
- **Active Token Check**: Always check localStorage for existing active tokens before allowing joins
- **Rate Limiting**: Implement client-side rate limiting (e.g., 1 join per 30 seconds)
- **Input Validation**: Validate customer names (length limits, no special chars if needed)

## 2. Database Protection (Server-Side)
- **Partial Unique Index**: Prevents multiple active tokens per session
- **RLS Policies**: Strict policies ensure only admins can modify queue items
- **Trigger Validation**: Automatic token/position generation prevents manipulation

## 3. Additional Security Measures
- **IP-based Rate Limiting**: Consider Supabase Edge Functions for IP tracking
- **Captcha**: For high-traffic systems, add reCAPTCHA on join
- **Session Expiration**: Clear localStorage after reasonable time
- **Audit Logging**: Log all queue operations for monitoring

## 4. Monitoring & Alerts
- **Queue Stats**: Monitor unusual join patterns
- **Admin Authentication**: Log admin actions
- **Realtime Alerts**: Notify admins of suspicious activity

## 5. Production Considerations
- **Supabase Limits**: Be aware of anon key rate limits
- **Database Performance**: Indexes on session_id and status
- **Backup Strategy**: Regular backups of queue data
- **Failover**: Plan for database downtime scenarios

## 6. User Experience
- **Clear Messaging**: Inform users about one-active-token policy
- **Status Page**: Allow users to check their token status
- **Notifications**: Optional email/SMS for status updates (if collected)