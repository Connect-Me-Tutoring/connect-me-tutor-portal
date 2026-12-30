-- The chat list reads each room's newest message, and opening a chat reads the room in order.
-- Without this, each of those scans every message.
create index if not exists messages_room_id_created_at_idx
  on public.messages (room_id, created_at desc);
