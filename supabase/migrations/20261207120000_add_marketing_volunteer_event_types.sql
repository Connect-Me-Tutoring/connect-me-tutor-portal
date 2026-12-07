-- Add Marketing and Volunteer event types.
--
-- Non-tutoring hours (e.g. a marketing position or volunteer work) are logged
-- by admins as Events. The event_type enum had no option for them, so they
-- could only be filed under 'Other'. The hours RPCs (get_all_event_hours_batch,
-- get_event_hours_range_batch, get_total_event_hours_range, ...) iterate over
-- enum_range(NULL::event_type) or sum all Events rows without filtering by
-- type, so the new values are counted like every other event type.

alter type public.event_type add value if not exists 'Marketing';
alter type public.event_type add value if not exists 'Volunteer';
