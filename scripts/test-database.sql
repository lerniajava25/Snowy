\set ON_ERROR_STOP on
\echo 'Snowy PostgreSQL integrity tests (synthetic data; no application/concurrency tests)'
-- Run in a fresh psql session against the migrated local database.
-- All fixtures and temporary helpers are rolled back. Identity sequences can advance.
-- On failure ON_ERROR_STOP exits psql; disconnect rolls back the open transaction.
BEGIN;
SET LOCAL search_path = pg_temp, public, pg_catalog;
SET LOCAL client_min_messages = notice;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TEMP TABLE test_results (label TEXT NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE test_fixtures (
    table_name TEXT PRIMARY KEY,
    row_id BIGINT,
    payload JSONB NOT NULL
) ON COMMIT DROP;

CREATE FUNCTION pg_temp.assert_true(label TEXT, condition BOOLEAN)
RETURNS VOID LANGUAGE plpgsql AS $function$
BEGIN
    IF condition IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'FAIL: %', label;
    END IF;
    INSERT INTO pg_temp.test_results VALUES (label);
    RAISE NOTICE 'PASS: %', label;
END;
$function$;

-- Each statement runs inside an exception subtransaction. Even successful probes
-- are undone by the private sentinel exception, keeping fixture rows unchanged.
CREATE FUNCTION pg_temp.run_test(
    label TEXT, statement TEXT, expected_state TEXT DEFAULT '00000',
    expected_constraint TEXT DEFAULT NULL, expected_column TEXT DEFAULT NULL,
    expected_rows BIGINT DEFAULT 1
) RETURNS VOID LANGUAGE plpgsql AS $function$
DECLARE
    actual_state TEXT;
    actual_constraint TEXT;
    actual_column TEXT;
    actual_message TEXT;
    affected BIGINT;
    succeeded BOOLEAN := FALSE;
BEGIN
    BEGIN
        EXECUTE statement;
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF expected_rows IS NOT NULL AND affected <> expected_rows THEN
            RAISE EXCEPTION 'Expected % affected rows, got %', expected_rows, affected;
        END IF;
        succeeded := TRUE;
        RAISE EXCEPTION USING ERRCODE = 'ZT001', MESSAGE = 'Rollback successful probe';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE,
            actual_constraint = CONSTRAINT_NAME, actual_column = COLUMN_NAME,
            actual_message = MESSAGE_TEXT;
        IF succeeded AND actual_state = 'ZT001' THEN
            actual_state := '00000';
        END IF;
    END;
    IF actual_state IS DISTINCT FROM expected_state
        OR (expected_constraint IS NOT NULL AND actual_constraint IS DISTINCT FROM expected_constraint)
        OR (expected_column IS NOT NULL AND actual_column IS DISTINCT FROM expected_column) THEN
        RAISE EXCEPTION 'FAIL: %; expected SQLSTATE %, constraint %, column %; got %, %, % (%)',
            label, expected_state, expected_constraint, expected_column,
            actual_state, actual_constraint, actual_column, actual_message;
    END IF;
    INSERT INTO pg_temp.test_results VALUES (label);
    RAISE NOTICE 'PASS: % [SQLSTATE %]', label, actual_state;
END;
$function$;

-- Explicit fixture payloads omit defaults; jsonb_populate_record only supplies
-- listed columns, so identity/default behavior is exercised on every insert.
CREATE FUNCTION pg_temp.insert_fixture(target_table TEXT, overrides JSONB DEFAULT '{}'::JSONB)
RETURNS BIGINT LANGUAGE plpgsql AS $function$
DECLARE
    data JSONB;
    columns_sql TEXT;
    new_id BIGINT;
BEGIN
    SELECT payload || overrides INTO STRICT data
    FROM pg_temp.test_fixtures WHERE table_name = target_table;
    SELECT string_agg(format('%I', key), ', ' ORDER BY key) INTO columns_sql
    FROM jsonb_object_keys(data) AS keys(key);
    EXECUTE format(
        'INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING id',
        target_table, columns_sql, columns_sql, target_table
    ) INTO new_id USING data;
    RETURN new_id;
END;
$function$;

DO $tests$
DECLARE
    org_a BIGINT;
    org_b BIGINT;
    user_a BIGINT;
    user_b BIGINT;
    report_a BIGINT;
    report_b BIGINT;
    result_a BIGINT;
    request_a BIGINT;
    request_b BIGINT;
    item RECORD;
    field TEXT;
    value TEXT;
    state TEXT;
    target_name TEXT;
    row_id BIGINT;
    row_data JSONB;
    suffix TEXT := pg_backend_pid()::TEXT || '-' || txid_current()::TEXT;
    query TEXT;
    changes TEXT;
    expected TEXT;
    has_first BOOLEAN;
    has_second BOOLEAN;
BEGIN
    INSERT INTO pg_temp.test_fixtures (table_name, payload)
    VALUES ('organizations', jsonb_build_object('name', 'Synthetic Snowy test ' || suffix));
    org_a := pg_temp.insert_fixture('organizations');
    org_b := pg_temp.insert_fixture('organizations');
    UPDATE pg_temp.test_fixtures SET row_id = org_a WHERE table_name = 'organizations';

    INSERT INTO pg_temp.test_fixtures (table_name, payload) VALUES ('users', jsonb_build_object(
        'organization_id', org_a, 'email', 'snowy-test-' || suffix || '@example.invalid',
        'password_hash', 'synthetic-not-a-login-hash', 'first_name', 'Synthetic',
        'last_name', 'Test', 'role', 'USER'));
    user_a := pg_temp.insert_fixture('users');
    user_b := pg_temp.insert_fixture('users', jsonb_build_object(
        'organization_id', org_b, 'email', 'snowy-other-' || suffix || '@example.invalid'));
    UPDATE pg_temp.test_fixtures SET row_id = user_a WHERE table_name = 'users';

    INSERT INTO pg_temp.test_fixtures (table_name, payload) VALUES ('reports', jsonb_build_object(
        'organization_id', org_a, 'user_id', user_a, 'latitude', 0, 'longitude', 0,
        'snow_depth_cm', 0, 'image_key', 'synthetic/' || suffix || '.jpg', 'ai_status', 'PENDING'));
    report_a := pg_temp.insert_fixture('reports');
    result_a := pg_temp.insert_fixture('reports');
    report_b := pg_temp.insert_fixture('reports', jsonb_build_object('organization_id', org_b, 'user_id', user_b));
    UPDATE pg_temp.test_fixtures SET row_id = report_a WHERE table_name = 'reports';

    INSERT INTO pg_temp.test_fixtures (table_name, payload) VALUES ('measurement_requests', jsonb_build_object(
        'organization_id', org_a, 'requested_by', user_a, 'assignment_type', 'BROADCAST',
        'latitude', 0, 'longitude', 0, 'message', 'Synthetic measurement request', 'status', 'PENDING'));
    request_a := pg_temp.insert_fixture('measurement_requests');
    request_b := pg_temp.insert_fixture('measurement_requests', jsonb_build_object(
        'organization_id', org_b, 'requested_by', user_b));
    UPDATE pg_temp.test_fixtures SET row_id = request_a WHERE table_name = 'measurement_requests';

    INSERT INTO pg_temp.test_fixtures (table_name, payload) VALUES ('notifications', jsonb_build_object(
        'organization_id', org_a, 'user_id', user_a, 'title', 'Synthetic test', 'message', 'Synthetic notification'));
    UPDATE pg_temp.test_fixtures SET row_id = pg_temp.insert_fixture('notifications')
    WHERE table_name = 'notifications';

    -- Check successful inserts, identity generation, all timestamp/default values,
    -- and all optional columns. These are explicit expectations, not inferred
    -- from live NOT NULL metadata (which could itself be broken).
    FOR item IN SELECT * FROM pg_temp.test_fixtures LOOP
        EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id = $1', item.table_name)
        INTO row_data USING item.row_id;
        PERFORM pg_temp.assert_true(item.table_name || ': valid insert and generated identity',
            row_data IS NOT NULL AND (row_data->>'id')::BIGINT = item.row_id);
        PERFORM pg_temp.assert_true(item.table_name || ': created_at default',
            (row_data->>'created_at')::TIMESTAMPTZ = CURRENT_TIMESTAMP);
        IF item.table_name <> 'notifications' THEN
            PERFORM pg_temp.assert_true(item.table_name || ': updated_at default',
                (row_data->>'updated_at')::TIMESTAMPTZ = CURRENT_TIMESTAMP);
        END IF;
        IF item.table_name IN ('organizations', 'users') THEN
            PERFORM pg_temp.assert_true(item.table_name || ': enabled default', (row_data->>'enabled')::BOOLEAN);
        END IF;
        IF item.table_name = 'reports' THEN
            PERFORM pg_temp.assert_true('reports: version default', (row_data->>'version')::BIGINT = 0);
        END IF;
        FOREACH field IN ARRAY CASE item.table_name
            WHEN 'reports' THEN ARRAY['surface_type','description','ai_surface_type','ai_analysis','ai_model','ai_analyzed_at','confirmed_at','deleted_at']
            WHEN 'measurement_requests' THEN ARRAY['assigned_to','source_report_id','result_report_id','completed_at']
            WHEN 'notifications' THEN ARRAY['measurement_request_id','read_at']
            ELSE ARRAY[]::TEXT[] END LOOP
            PERFORM pg_temp.assert_true(item.table_name || ': optional ' || field,
                row_data ? field AND row_data->field = 'null'::JSONB);
        END LOOP;
        FOREACH field IN ARRAY CASE item.table_name
            WHEN 'organizations' THEN ARRAY['id','name','enabled','created_at','updated_at']
            WHEN 'users' THEN ARRAY['id','organization_id','email','password_hash','first_name','last_name','role','enabled','created_at','updated_at']
            WHEN 'reports' THEN ARRAY['id','organization_id','user_id','latitude','longitude','snow_depth_cm','image_key','ai_status','created_at','updated_at','version']
            WHEN 'measurement_requests' THEN ARRAY['id','organization_id','requested_by','assignment_type','latitude','longitude','message','status','created_at','updated_at']
            ELSE ARRAY['id','organization_id','user_id','title','message','created_at'] END LOOP
            -- PostgreSQL 17 NOT NULL errors report a column, not a named constraint.
            -- GENERATED ALWAYS forbids UPDATE id = NULL before NOT NULL is
            -- checked. An explicit overriding insert tests the PK nullability.
            query := CASE WHEN field = 'id' THEN
                format('SELECT pg_temp.insert_fixture(%L, ''{"id":null}''::JSONB)', item.table_name)
                ELSE format('UPDATE public.%I SET %I = NULL WHERE id = %s', item.table_name, field, item.row_id) END;
            PERFORM pg_temp.run_test(item.table_name || ': required ' || field, query,
                '23502', NULL, field);
        END LOOP;
        PERFORM pg_temp.run_test(item.table_name || ': primary key uniqueness',
            format('SELECT pg_temp.insert_fixture(%L, %L::JSONB)', item.table_name,
                (jsonb_build_object('id', item.row_id) || CASE item.table_name
                    WHEN 'users' THEN jsonb_build_object('organization_id', org_b,
                        'email', 'duplicate-id-' || suffix || '@example.invalid')
                    WHEN 'reports' THEN jsonb_build_object('organization_id', org_b, 'user_id', user_b)
                    WHEN 'measurement_requests' THEN jsonb_build_object('organization_id', org_b, 'requested_by', user_b)
                    WHEN 'notifications' THEN jsonb_build_object('organization_id', org_b, 'user_id', user_b)
                    ELSE '{}'::JSONB END)::TEXT), '23505', 'pk_' || item.table_name);
    END LOOP;

    -- The composite unique targets contain the globally unique id, so duplicate
    -- inserts can hit the PK first. Inspect the exact target definitions instead
    -- of assuming which redundant uniqueness check PostgreSQL will report.
    FOREACH target_name IN ARRAY ARRAY['users','reports','measurement_requests'] LOOP
        PERFORM pg_temp.assert_true(target_name || ': composite unique FK target',
            (SELECT array_agg(a.attname::TEXT ORDER BY k.ordinality) = ARRAY['organization_id','id']
             FROM pg_catalog.pg_constraint c
             CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ordinality)
             JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
             WHERE c.conrelid = format('public.%I', target_name)::REGCLASS
               AND c.conname = 'uq_' || target_name || '_organization_id' AND c.contype = 'u'));
    END LOOP;

    -- Type limits fail before CHECK constraints and have no constraint name.
    FOR item IN SELECT * FROM (VALUES
        ('organizations','name',255),
        ('users','email',255), ('users','password_hash',255),
        ('users','first_name',100), ('users','last_name',100), ('users','role',20),
        ('reports','surface_type',30), ('reports','description',1000),
        ('reports','image_key',500), ('reports','ai_surface_type',30),
        ('reports','ai_model',100), ('reports','ai_status',20),
        ('measurement_requests','assignment_type',20),
        ('measurement_requests','message',1000), ('measurement_requests','status',20),
        ('notifications','title',255), ('notifications','message',1000)
    ) AS limits(target, column_name, max_length) LOOP
        SELECT f.row_id INTO STRICT row_id FROM pg_temp.test_fixtures f WHERE f.table_name = item.target;
        PERFORM pg_temp.run_test(item.target || '.' || item.column_name || ': length limit',
            format('UPDATE public.%I SET %I = repeat(''x'', %s) WHERE id = %s',
                item.target, item.column_name, item.max_length + 1, row_id), '22001');
    END LOOP;

    PERFORM pg_temp.run_test('case-insensitive email uniqueness across organizations',
        format('UPDATE public.users SET email = upper((SELECT email FROM public.users WHERE id = %s)) WHERE id = %s', user_a, user_b),
        '23505', 'uq_users_email_lower');
    FOREACH value IN ARRAY ARRAY['USER','AGENT','ADMIN'] LOOP
        PERFORM pg_temp.run_test('valid role ' || value,
            format('UPDATE public.users SET role = %L WHERE id = %s', value, user_a));
    END LOOP;
    PERFORM pg_temp.run_test('invalid role', format('UPDATE public.users SET role = ''OWNER'' WHERE id = %s', user_a), '23514', 'ck_users_role');

    FOREACH field IN ARRAY ARRAY['surface_type','ai_surface_type'] LOOP
        FOREACH value IN ARRAY ARRAY['LOOSE_SNOW','PACKED_SNOW','SLUSH','ICE','WET_ASPHALT','DRY_ASPHALT','UNKNOWN','INVALID'] LOOP
            changes := format('%I = %L', field, value);
            IF field = 'surface_type' THEN changes := changes || ', confirmed_at = CURRENT_TIMESTAMP'; END IF;
            PERFORM pg_temp.run_test(field || ': ' || value,
                format('UPDATE public.reports SET %s WHERE id = %s', changes, report_a),
                CASE WHEN value = 'INVALID' THEN '23514' ELSE '00000' END,
                CASE WHEN value = 'INVALID' THEN 'ck_reports_' || field END);
        END LOOP;
    END LOOP;

    -- Both coordinate columns on both tables, including exact legal boundaries.
    FOREACH target_name IN ARRAY ARRAY['reports','measurement_requests'] LOOP
        row_id := CASE target_name WHEN 'reports' THEN report_a ELSE request_a END;
        FOREACH field IN ARRAY ARRAY['latitude','longitude'] LOOP
            FOREACH value IN ARRAY ARRAY['0','-90','90','-180','180','-90.0001','90.0001','-180.0001','180.0001','NaN','Infinity','-Infinity'] LOOP
                expected := '23514';
                IF value NOT IN ('NaN','Infinity','-Infinity') THEN
                    IF abs(value::NUMERIC) <= (CASE field WHEN 'latitude' THEN 90 ELSE 180 END) THEN
                        expected := '00000';
                    END IF;
                END IF;
                PERFORM pg_temp.run_test(target_name || '.' || field || ': ' || value,
                    format('UPDATE public.%I SET %I = %L::DOUBLE PRECISION WHERE id = %s', target_name, field, value, row_id),
                    expected, CASE WHEN expected = '23514' THEN 'ck_' || target_name || '_' || field END);
            END LOOP;
        END LOOP;
    END LOOP;
    FOREACH value IN ARRAY ARRAY['0','0.01','9999.99','-0.01','NaN','Infinity','-Infinity','10000'] LOOP
        expected := CASE WHEN value IN ('Infinity','-Infinity','10000') THEN '22003'
            WHEN value IN ('-0.01','NaN') THEN '23514' ELSE '00000' END;
        -- NUMERIC(6,2) rejects infinities/overflow before the CHECK is evaluated.
        PERFORM pg_temp.run_test('snow depth: ' || value,
            format('UPDATE public.reports SET snow_depth_cm = %L::NUMERIC WHERE id = %s', value, report_a),
            expected, CASE WHEN expected = '23514' THEN 'ck_reports_snow_depth' END);
    END LOOP;
    FOREACH value IN ARRAY ARRAY['','   '] LOOP
        PERFORM pg_temp.run_test('blank image key: ' || quote_literal(value),
            format('UPDATE public.reports SET image_key = %L WHERE id = %s', value, report_a), '23514', 'ck_reports_image_key');
    END LOOP;
    PERFORM pg_temp.run_test('classification without confirmation',
        format('UPDATE public.reports SET surface_type = ''ICE'' WHERE id = %s', report_a), '23514', 'ck_reports_confirmation');
    PERFORM pg_temp.run_test('confirmation without classification',
        format('UPDATE public.reports SET confirmed_at = CURRENT_TIMESTAMP WHERE id = %s', report_a), '23514', 'ck_reports_confirmation');
    PERFORM pg_temp.run_test('negative report version',
        format('UPDATE public.reports SET version = -1 WHERE id = %s', report_a), '23514', 'ck_reports_version');
    PERFORM pg_temp.run_test('positive report version', format('UPDATE public.reports SET version = 1 WHERE id = %s', report_a));

    FOREACH state IN ARRAY ARRAY['PENDING','PROCESSING','COMPLETED','FAILED'] LOOP
        FOREACH has_first IN ARRAY ARRAY[FALSE,TRUE] LOOP
            FOREACH has_second IN ARRAY ARRAY[FALSE,TRUE] LOOP
                expected := CASE WHEN state = 'COMPLETED' AND NOT (has_first AND has_second) THEN '23514' ELSE '00000' END;
                PERFORM pg_temp.run_test(format('AI %s: classification=%s timestamp=%s; manual UNKNOWN', state, has_first, has_second),
                    format('UPDATE public.reports SET ai_status = %L, ai_surface_type = %s, ai_analyzed_at = %s, surface_type = ''UNKNOWN'', confirmed_at = CURRENT_TIMESTAMP WHERE id = %s',
                        state, CASE WHEN has_first THEN quote_literal('ICE') ELSE 'NULL' END,
                        CASE WHEN has_second THEN 'CURRENT_TIMESTAMP' ELSE 'NULL' END, report_a),
                    expected, CASE WHEN expected = '23514' THEN 'ck_reports_ai_completion' END);
            END LOOP;
        END LOOP;
    END LOOP;
    PERFORM pg_temp.run_test('invalid AI status',
        format('UPDATE public.reports SET ai_status = ''INVALID'' WHERE id = %s', report_a), '23514', 'ck_reports_ai_status');

    PERFORM pg_temp.run_test('invalid assignment type',
        format('UPDATE public.measurement_requests SET assignment_type = ''INVALID'' WHERE id = %s', request_a), '23514', 'ck_measurement_requests_assignment_type');
    PERFORM pg_temp.run_test('invalid request status',
        format('UPDATE public.measurement_requests SET status = ''INVALID'' WHERE id = %s', request_a), '23514', 'ck_measurement_requests_status');
    PERFORM pg_temp.run_test('individual requires assignee',
        format('UPDATE public.measurement_requests SET assignment_type = ''INDIVIDUAL'' WHERE id = %s', request_a), '23514', 'ck_measurement_requests_individual_assignee');
    PERFORM pg_temp.run_test('individual pending with assignee',
        format('UPDATE public.measurement_requests SET assignment_type = ''INDIVIDUAL'', assigned_to = %s WHERE id = %s', user_a, request_a));
    PERFORM pg_temp.run_test('pending broadcast cannot have assignee',
        format('UPDATE public.measurement_requests SET assigned_to = %s WHERE id = %s', user_a, request_a), '23514', 'ck_measurement_requests_pending_broadcast');
    FOREACH state IN ARRAY ARRAY['IN_PROGRESS','COMPLETED'] LOOP
        changes := CASE WHEN state = 'COMPLETED' THEN format(', result_report_id = %s, completed_at = CURRENT_TIMESTAMP', result_a) ELSE '' END;
        PERFORM pg_temp.run_test(state || ' broadcast requires assignee',
            format('UPDATE public.measurement_requests SET status = %L%s WHERE id = %s', state, changes, request_a), '23514', 'ck_measurement_requests_accepted_assignee');
    END LOOP;
    -- Full completion-field truth table, with a valid individual assignee so that
    -- no other assignment CHECK masks ck_measurement_requests_completion.
    FOREACH state IN ARRAY ARRAY['PENDING','IN_PROGRESS','COMPLETED','CANCELLED'] LOOP
        FOREACH has_first IN ARRAY ARRAY[FALSE,TRUE] LOOP
            FOREACH has_second IN ARRAY ARRAY[FALSE,TRUE] LOOP
                expected := CASE WHEN (state = 'COMPLETED' AND has_first AND has_second)
                    OR (state <> 'COMPLETED' AND NOT has_first AND NOT has_second) THEN '00000' ELSE '23514' END;
                PERFORM pg_temp.run_test(format('request %s: result=%s timestamp=%s', state, has_first, has_second),
                    format('UPDATE public.measurement_requests SET assignment_type = ''INDIVIDUAL'', assigned_to = %s, status = %L, result_report_id = %s, completed_at = %s WHERE id = %s',
                        user_a, state, CASE WHEN has_first THEN result_a::TEXT ELSE 'NULL' END,
                        CASE WHEN has_second THEN 'CURRENT_TIMESTAMP' ELSE 'NULL' END, request_a),
                    expected, CASE WHEN expected = '23514' THEN 'ck_measurement_requests_completion' END);
            END LOOP;
        END LOOP;
    END LOOP;
    PERFORM pg_temp.run_test('valid assigned broadcast in progress',
        format('UPDATE public.measurement_requests SET assigned_to = %s, status = ''IN_PROGRESS'' WHERE id = %s', user_a, request_a));
    PERFORM pg_temp.run_test('valid completed broadcast with distinct source/result',
        format('UPDATE public.measurement_requests SET assigned_to = %s, status = ''COMPLETED'', source_report_id = %s, result_report_id = %s, completed_at = CURRENT_TIMESTAMP WHERE id = %s', user_a, report_a, result_a, request_a));
    PERFORM pg_temp.run_test('source cannot equal result',
        format('UPDATE public.measurement_requests SET assigned_to = %s, status = ''COMPLETED'', source_report_id = %s, result_report_id = %s, completed_at = CURRENT_TIMESTAMP WHERE id = %s', user_a, report_a, report_a, request_a), '23514', 'ck_measurement_requests_distinct_reports');

    -- Exercise every composite FK with an existing ID in the wrong organization.
    FOR item IN SELECT * FROM (VALUES
        ('reports','user_id',user_b,'fk_reports_organization_user',''),
        ('measurement_requests','requested_by',user_b,'fk_measurement_requests_requester',''),
        ('measurement_requests','assigned_to',user_b,'fk_measurement_requests_assignee',', status = ''IN_PROGRESS'''),
        ('measurement_requests','source_report_id',report_b,'fk_measurement_requests_source_report',''),
        ('measurement_requests','result_report_id',report_b,'fk_measurement_requests_result_report',format(', status = ''COMPLETED'', assigned_to = %s, completed_at = CURRENT_TIMESTAMP', user_a)),
        ('notifications','user_id',user_b,'fk_notifications_recipient',''),
        ('notifications','measurement_request_id',request_b,'fk_notifications_measurement_request','')
    ) AS cases(target, column_name, foreign_id, constraint_name, extra) LOOP
        SELECT f.row_id INTO STRICT row_id FROM pg_temp.test_fixtures f WHERE f.table_name = item.target;
        PERFORM pg_temp.run_test('organization isolation: ' || item.constraint_name,
            format('UPDATE public.%I SET %I = %s%s WHERE id = %s', item.target, item.column_name, item.foreign_id, item.extra, row_id),
            '23503', item.constraint_name);
    END LOOP;
    PERFORM pg_temp.run_test('notification with same-organization request',
        format('UPDATE public.notifications SET measurement_request_id = %s WHERE id = %s', request_a,
            (SELECT f.row_id FROM pg_temp.test_fixtures f WHERE f.table_name = 'notifications')));

    -- Isolate each FK in its own rolled-back probe. The new parent has exactly
    -- one child relationship, preventing another FK from masking a missing rule.
    FOR item IN SELECT * FROM (VALUES
        ('users','organization_id','organizations','fk_users_organization'),
        ('reports','organization_id','organizations','fk_reports_organization'),
        ('measurement_requests','organization_id','organizations','fk_measurement_requests_organization'),
        ('notifications','organization_id','organizations','fk_notifications_organization'),
        ('reports','user_id','users','fk_reports_organization_user'),
        ('measurement_requests','requested_by','users','fk_measurement_requests_requester'),
        ('measurement_requests','assigned_to','users','fk_measurement_requests_assignee'),
        ('measurement_requests','source_report_id','reports','fk_measurement_requests_source_report'),
        ('measurement_requests','result_report_id','reports','fk_measurement_requests_result_report'),
        ('notifications','user_id','users','fk_notifications_recipient'),
        ('notifications','measurement_request_id','measurement_requests','fk_notifications_measurement_request')
    ) AS edges(child_table, child_column, parent_table, constraint_name) LOOP
        -- The direct organization FKs on reports/requests/notifications overlap
        -- with mandatory user composite FKs. Verify their RESTRICT metadata;
        -- test deletion via a dedicated organization's user below.
        PERFORM pg_temp.assert_true('RESTRICT definition: ' || item.constraint_name,
            (SELECT c.confdeltype = 'r' FROM pg_catalog.pg_constraint c
             WHERE c.conrelid = format('public.%I', item.child_table)::REGCLASS
               AND c.conname = item.constraint_name AND c.contype = 'f'));
        IF item.parent_table = 'organizations' AND item.child_table <> 'users' THEN CONTINUE; END IF;
        changes := CASE
            WHEN item.child_column = 'assigned_to' THEN ', ''status'', ''IN_PROGRESS'''
            WHEN item.child_column = 'result_report_id' THEN format(', ''status'', ''COMPLETED'', ''assigned_to'', %s, ''completed_at'', CURRENT_TIMESTAMP', user_a)
            ELSE '' END;
        query := format($sql$
            DO $probe$
            DECLARE parent_id BIGINT;
            BEGIN
                parent_id := pg_temp.insert_fixture(%L, %s);
                PERFORM pg_temp.insert_fixture(%L, jsonb_build_object(%L, parent_id%s%s));
                DELETE FROM public.%I WHERE id = parent_id;
            END;
            $probe$;
        $sql$, item.parent_table,
            CASE WHEN item.parent_table = 'users' THEN format('jsonb_build_object(''email'', %L)', 'delete-parent-' || suffix || '@example.invalid') ELSE '''{}''::JSONB' END,
            item.child_table, item.child_column, changes,
            CASE WHEN item.child_table = 'users' THEN format(', ''email'', %L', 'delete-child-' || suffix || '@example.invalid') ELSE '' END,
            item.parent_table);
        PERFORM pg_temp.run_test('restrict deletion: ' || item.constraint_name, query, '23503', item.constraint_name, NULL, NULL);
    END LOOP;

    -- Soft deletion must preserve source/result references (filtering is a service concern).
    UPDATE public.measurement_requests SET assigned_to = user_a, status = 'COMPLETED',
        source_report_id = report_a, result_report_id = result_a, completed_at = CURRENT_TIMESTAMP
    WHERE id = request_a;
    UPDATE public.reports SET deleted_at = CURRENT_TIMESTAMP WHERE id IN (report_a, result_a);
    PERFORM pg_temp.assert_true('soft deletion preserves request history',
        (SELECT source_report_id = report_a AND result_report_id = result_a
         FROM public.measurement_requests WHERE id = request_a));
END;
$tests$;

SELECT count(*) AS passed_tests, 'PASS: all integrity checks completed; rolling back fixtures' AS summary
FROM pg_temp.test_results;
ROLLBACK;
\echo 'PASS: transaction rolled back; no test rows or helpers remain. Identity sequences may have advanced.'
