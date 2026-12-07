-- =========================================================================
-- Migration: 036_native_calendar_blocks.sql
-- Description:
--   1. Creates organization-scoped `calendar_blocks` table supporting:
--      - Business-wide busy/blocked periods (BUSINESS_BLOCK)
--      - Holidays & full-day closures (HOLIDAY)
--      - Optional staff-specific time off / breaks (STAFF_TIME_OFF)
--   2. Adds composite tenant & time-window indexes for fast availability checks.
--   3. Idempotently backfills missing 7-day `availability_rules` rows (0=Sun..6=Sat)
--      ONLY where a (organization_id, day_of_week) row does not yet exist,
--      never modifying or overwriting any existing organization schedules or appointments.
-- =========================================================================

-- 1. Calendar Blocks Table
CREATE TABLE IF NOT EXISTS calendar_blocks (
    id VARCHAR(64) PRIMARY KEY,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    staff_id VARCHAR(64) REFERENCES salon_staff(id) ON DELETE CASCADE,
    block_type VARCHAR(40) NOT NULL DEFAULT 'BUSINESS_BLOCK',
    title VARCHAR(255) NOT NULL,
    notes TEXT,
    start_time TIMESTAMP WITH TIME ZONE NOT NULL,
    end_time TIMESTAMP WITH TIME ZONE NOT NULL,
    is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_calendar_blocks_interval CHECK (end_time > start_time),
    CONSTRAINT chk_calendar_blocks_type CHECK (block_type IN ('BUSINESS_BLOCK', 'HOLIDAY', 'STAFF_TIME_OFF'))
);

CREATE INDEX IF NOT EXISTS idx_calendar_blocks_org_times
    ON calendar_blocks(organization_id, start_time, end_time);

CREATE INDEX IF NOT EXISTS idx_calendar_blocks_org_staff_times
    ON calendar_blocks(organization_id, staff_id, start_time, end_time);

-- 2. Idempotent 7-Day Availability Rules Backfill (additive only)
DO $$
DECLARE
    org_rec RECORD;
    d INT;
    bs_hours_json JSONB;
    day_entry JSONB;
    v_start VARCHAR(10);
    v_end VARCHAR(10);
    v_cand_start VARCHAR(10);
    v_cand_end VARCHAR(10);
    v_is_avail BOOLEAN;
    v_closed_raw TEXT;
    v_open_raw TEXT;
    v_new_id VARCHAR(64);
BEGIN
    FOR org_rec IN
        SELECT o.id AS org_id, bs.business_hours AS raw_hours
        FROM organizations o
        LEFT JOIN business_settings bs ON bs.organization_id = o.id
    LOOP
        bs_hours_json := NULL;
        IF org_rec.raw_hours IS NOT NULL AND trim(org_rec.raw_hours) <> '' THEN
            BEGIN
                bs_hours_json := org_rec.raw_hours::jsonb;
            EXCEPTION WHEN OTHERS THEN
                bs_hours_json := NULL;
            END;
        END IF;

        FOR d IN 0..6 LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM availability_rules ar
                WHERE ar.organization_id = org_rec.org_id
                  AND ar.day_of_week = d
            ) THEN
                v_start := '09:00';
                v_end := '17:00';
                v_is_avail := (d BETWEEN 1 AND 5);

                IF bs_hours_json IS NOT NULL AND jsonb_typeof(bs_hours_json) = 'array' THEN
                    day_entry := NULL;
                    BEGIN
                        SELECT elem INTO day_entry
                        FROM jsonb_array_elements(bs_hours_json) elem
                        WHERE jsonb_typeof(elem) = 'object'
                          AND COALESCE(elem->>'dayOfWeek', '') ~ '^[0-6]$'
                          AND (elem->>'dayOfWeek')::int = d
                        LIMIT 1;
                    EXCEPTION WHEN OTHERS THEN
                        day_entry := NULL;
                    END;

                    IF day_entry IS NOT NULL AND jsonb_typeof(day_entry) = 'object' THEN
                        v_cand_start := COALESCE(trim(day_entry->>'openTime'), '');
                        v_cand_end := COALESCE(trim(day_entry->>'closeTime'), '');
                        IF v_cand_start ~ '^([01]\d|2[0-3]):[0-5]\d$'
                           AND v_cand_end ~ '^([01]\d|2[0-3]):[0-5]\d$'
                           AND v_cand_start < v_cand_end THEN
                            v_start := v_cand_start;
                            v_end := v_cand_end;
                        END IF;

                        IF day_entry ? 'isClosed' THEN
                            v_closed_raw := lower(trim(COALESCE(day_entry->>'isClosed', '')));
                            IF v_closed_raw IN ('true', 'false') THEN
                                v_is_avail := NOT (v_closed_raw = 'true');
                            END IF;
                        ELSIF day_entry ? 'isOpen' THEN
                            v_open_raw := lower(trim(COALESCE(day_entry->>'isOpen', '')));
                            IF v_open_raw IN ('true', 'false') THEN
                                v_is_avail := (v_open_raw = 'true');
                            END IF;
                        END IF;
                    END IF;
                END IF;

                v_new_id := md5(org_rec.org_id || ':' || d::text || ':' || clock_timestamp()::text || ':' || random()::text);
                INSERT INTO availability_rules (
                    id,
                    organization_id,
                    day_of_week,
                    start_time,
                    end_time,
                    slot_duration_minutes,
                    buffer_minutes,
                    is_available,
                    created_at,
                    updated_at
                ) VALUES (
                    v_new_id,
                    org_rec.org_id,
                    d,
                    v_start,
                    v_end,
                    30,
                    10,
                    v_is_avail,
                    CURRENT_TIMESTAMP,
                    CURRENT_TIMESTAMP
                );
            END IF;
        END LOOP;
    END LOOP;
END $$;
