-- Count student no-shows toward tutoring hours alongside completed sessions.

CREATE OR REPLACE FUNCTION public.get_all_session_hours(input_user_id text)
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(SUM(duration), 0)
    FROM "Sessions"
    WHERE tutor_id::text = input_user_id AND status IN ('Complete', 'Student Did Not Attend')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_all_session_hours_batch()
RETURNS jsonb
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(
      jsonb_object_agg(
        tutor_id::text,
        total_hours
      ),
      '{}'::jsonb
    )
    FROM (
      SELECT tutor_id, SUM(duration) as total_hours
      FROM "Sessions"
      WHERE status IN ('Complete', 'Student Did Not Attend')
      GROUP BY tutor_id
    ) final
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_all_session_hours_with_student(input_tutor_id text, input_student_id text)
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(SUM(duration), 0)
    FROM "Sessions"
    WHERE tutor_id::text = input_tutor_id
      AND student_id::text = input_student_id
      AND status IN ('Complete', 'Student Did Not Attend')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_session_hours_range(input_tutor_id text, input_start_date timestamp with time zone, input_end_date timestamp with time zone)
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(SUM(duration), 0)
    FROM "Sessions"
    WHERE tutor_id::text = input_tutor_id
      AND status IN ('Complete', 'Student Did Not Attend')
      AND date >= input_start_date
      AND date <= input_end_date
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_session_hours_range_batch(start_date timestamp with time zone, end_date timestamp with time zone)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(
      jsonb_object_agg(
        t.tutor_id::text,
        hours
      ),
      '{}'::jsonb
    )
    FROM (
      SELECT tutor_id, SUM(duration) as hours
      FROM "Sessions"
      WHERE status IN ('Complete', 'Student Did Not Attend')
        AND start_date <= date
        AND end_date >= date
      GROUP BY tutor_id
    ) t
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_session_hours_range_with_student(input_tutor_id text, input_student_id text, input_start_date timestamp with time zone, input_end_date timestamp with time zone)
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(SUM(duration), 0)
    FROM "Sessions"
    WHERE tutor_id::text = input_tutor_id
      AND student_id::text = input_student_id
      AND status IN ('Complete', 'Student Did Not Attend')
      AND date >= input_start_date
      AND date <= input_end_date
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_session_hours_by_student(p_tutor_id text)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(json_agg(
      json_build_object(
        'studentId', t.student_id,
        'firstName', COALESCE(t.first_name, 'Previous Students'),
        'lastName', COALESCE(t.last_name, ''),
        'hours', t.total_duration
      )
    )::jsonb, '{}'::jsonb)
    FROM (
      SELECT s.student_id, sp.first_name, sp.last_name, SUM(s.duration) as total_duration
      FROM "Sessions" s
      LEFT JOIN "Profiles" sp ON s.student_id = sp.id
      WHERE s.tutor_id::text = p_tutor_id
        AND s.status IN ('Complete', 'Student Did Not Attend')
      GROUP BY s.student_id, sp.first_name, sp.last_name
    ) t
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_total_session_hours_range(start_date timestamp with time zone, end_date timestamp with time zone)
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(SUM(duration), 0)
    FROM "Sessions"
    WHERE "date" >= start_date
      AND "date" <= end_date
      AND status IN ('Complete', 'Student Did Not Attend')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_total_hours()
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT session_hours + event_hours
    FROM (
      SELECT SUM(duration) as session_hours
      FROM "Sessions"
      WHERE status IN ('Complete', 'Student Did Not Attend')
    ) as session_data
    CROSS JOIN (
      SELECT SUM(hours) as event_hours
      FROM "Events"
    ) as event_data
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_total_hours_range(start_date timestamp with time zone, end_date timestamp with time zone)
RETURNS real
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(session_hours, 0) + COALESCE(event_hours, 0)
    FROM (
      SELECT SUM(duration) as session_hours
      FROM "Sessions"
      WHERE date >= start_date
        AND date <= end_date
        AND status IN ('Complete', 'Student Did Not Attend')
    ) as session_data
    CROSS JOIN (
      SELECT SUM(hours) as event_hours
      FROM "Events"
      WHERE date >= start_date
        AND date <= end_date
    ) as event_data
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_all_hours_batch()
RETURNS jsonb
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT jsonb_object_agg(
      at.tutor_id::text,
      COALESCE(st.session_hours, 0) + COALESCE(et.event_hours, 0)
    )
    FROM (
      SELECT DISTINCT tutor_id FROM (
        SELECT tutor_id FROM "Sessions"
        WHERE status IN ('Complete', 'Student Did Not Attend') AND tutor_id is not null
        UNION
        SELECT tutor_id FROM "Events"
      ) t
    ) at
    LEFT JOIN (
      SELECT tutor_id, SUM(duration) as session_hours
      FROM "Sessions"
      WHERE status IN ('Complete', 'Student Did Not Attend') AND tutor_id is not null
      GROUP BY tutor_id
    ) st ON at.tutor_id = st.tutor_id
    LEFT JOIN (
      SELECT tutor_id, SUM(hours) as event_hours
      FROM "Events"
      WHERE tutor_id is not null
      GROUP BY tutor_id
    ) et ON at.tutor_id = et.tutor_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_hours_range_batch(start_date timestamp with time zone, end_date timestamp with time zone)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(
      jsonb_object_agg(
        tutor_id::text,
        total_hours
      ),
      '{}'::jsonb
    )
    FROM (
      SELECT
        tutor_id,
        SUM(hours) as total_hours
      FROM (
        SELECT tutor_id, duration as hours
        FROM "Sessions"
        WHERE status IN ('Complete', 'Student Did Not Attend')
          AND start_date <= date
          AND end_date >= date

        UNION ALL

        SELECT tutor_id, hours
        FROM "Events"
        WHERE date >= start_date
          AND date <= end_date
      ) combined
      GROUP BY tutor_id
    ) final
  );
END;
$$;
