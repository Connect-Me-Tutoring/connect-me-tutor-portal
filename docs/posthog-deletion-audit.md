# PostHog deletion audit schema

Every successfully deleted profile, enrollment, pairing, session, or event row that the app
deletes produces a `destructive_activity` event. Rows removed as side effects (for example
Notifications cleared before a session is deleted, or rows the database removes by cascade) are
not logged individually. PostHog delivery is best-effort and is not a permanent database audit
log.

## Common audit metadata

All events include `action`, `resource_type`, `resource_id`, `source`, `reason`, `actor_type`,
`actor_user_id`, `actor_profile_id`, `actor_role`, `related_resource_type`,
`related_resource_ids_json`, `deleted_object_json`, and `timestamp`.

The requested resource-specific data is deliberately limited to the fields below.

## Profile deletions

- `profile_name`
- `profile_email`

## Enrollment deletions

- `enrollment_date` (the enrollment `start_date`)
- `enrollment_duration`
- `student_name`
- `student_email`
- `tutor_name`
- `tutor_email`

## Pairing deletions

- `student_name`
- `student_email`
- `tutor_name`
- `tutor_email`

`deleted_object_json` contains only the corresponding fields above plus the deleted row ID used by
the common audit metadata. Token, secret, password, and API-key fields remain redacted globally.

## Session deletions

`deleted_object_json` contains only `id`, `enrollment_id`, `tutor_id`, `student_id`, `date`,
`duration`, `status`, `is_first_session`, and `is_standalone`. Free-text columns
(`session_exit_form`, `summary`) are never sent.

Event deletions use the common properties and a redacted JSON snapshot of the deleted row.
