# Rased Activity Monitoring

## Purpose

Activity Monitoring is an operational visibility feature for administrators. It is not a security audit log. It tracks meaningful product usage events so the team can understand whether users and ports are actively using Rased.

## Environment

The feature is enabled for staging images by default through `RASED_IMAGE_TAG` containing `staging` or `RASED_BASE_PATH=/staging`.

It can also be enabled explicitly with:

```text
RASED_ENABLE_ACTIVITY_MONITORING=1
```

Do not enable it in production without review.

## Storage

Backend storage uses SQLite in:

```text
/app/data/activity.sqlite3
```

The table is append-only for lightweight operational events. Indexes are created for time, user, port, and event type to support dashboard filtering.

## Event Model

Important fields:

- `occurred_at`
- `user_id`
- `email`
- `role`
- `port_cd`
- `event_type`
- `event_label`
- `page_path`
- `module`
- `metadata_json`

Tracked events should stay meaningful, such as login, page opened, filter changed, chart clicked, manual resource added, export started, idle, returned from idle, and session expired.

## API

### Record Event

```http
POST /api/activity/events
```

Authenticated user endpoint. Non-admin users may only record events for their assigned port.

### Recent Events

```http
GET /api/activity/events
```

Admin only. Supports server-side filtering and cursor pagination.

### Monitoring Snapshot

```http
GET /api/activity/monitoring
```

Admin only. Returns KPIs, users, ports, recent events, event type summary, hourly heatmap, and operational insights.

## Status Rules

Defaults:

- Active: activity within 10 minutes.
- Idle: activity within 30 minutes.
- Offline: activity within 7 days.
- Inactive: no activity beyond 7 days.

Configurable with:

```text
RASED_ACTIVITY_ACTIVE_MINUTES
RASED_ACTIVITY_IDLE_MINUTES
RASED_ACTIVITY_INACTIVE_DAYS
```

## Frontend Route

```text
/monitoring
```

On staging gateway:

```text
/staging/monitoring
```

The page is protected by the normal Rased auth gate and renders content only for admin users.
