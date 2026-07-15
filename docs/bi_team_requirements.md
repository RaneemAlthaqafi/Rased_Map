# BI Team Requirements for Rasid Scheduled Exports

Rasid needs local/internal scheduled exports from the internal Power BI Report Server or reporting portal. Rasid does not require Power BI Service cloud APIs, Azure app registration, external storage, third-party automation tools, or external email delivery.

## Minimum Required Outputs

1. Daily Actuals
2. Hourly Predictions

Optional outputs:

- Aligned Forecast
- Events / holidays

## Preferred Destination

Export files to a UNC file share or local folder that is accessible by both:

- the Report Server service account or scheduled export account
- the Rasid machine running Docker

Example placeholder paths:

- `\\INTERNAL-FILE-SERVER\rasid-drop\incoming`
- `D:\rasid-drop\incoming`

Do not put real internal portal URLs, credentials, or authority-only links in source code, documentation, tests, or configuration.

## Preferred Formats

Use CSV or XLSX. CSV is easiest to validate and troubleshoot; XLSX is also supported.

## Required Schemas

Daily Actuals:

```text
SERIES, PORT_NAME, PORT_CD, GROUP, SEGMENT, ARRIVAL, DEPARTURE, LATITUDE, LONGITUDE, DATE, VOLUME
```

Hourly Predictions:

```text
PORT_CD, DDATE, HHOUR, GGROUP, FF, RATIO, total_PREDICT, PREDICT, TRAN_TYPE_NAME
```

Aligned Forecast:

```text
DATE, PORT_CODE, GROUP, SOURCE, CFE_UPPER, CFE_LOWER, PROD_BEST_FORECAST
```

Events:

```text
Date, Day, Country, Event_Type, Event_Behavior, Event_Name, Day_Number, Event_Category_New
```

## If PBIX Scheduled Export Is Not Enough

If the current PBIX/dashboard cannot export the required datasets directly on a schedule, create paginated/RDL reports for:

- Daily Actuals
- Hourly Predictions
- Aligned Forecast, if needed

These reports should render to CSV or Excel Open XML from the internal Report Server.

## Optional Future Report Server URL Export

If IT can provide a supported Report Server execution URL, Rasid can later add a disabled-by-default `pbirs-url-export` mode. IT must provide:

- execution URL placeholder and parameter contract
- rendering format, such as CSV or Excel Open XML
- authentication method
- service account permissions
- scheduling and network access details

Do not use a real internal URL in committed files. Use placeholders such as `<INTERNAL_REPORT_SERVER_EXPORT_URL>`.

## Security Constraints

- Do not send files to external cloud storage.
- Do not email files externally.
- Do not use third-party automation tools.
- Do not commit credentials.
- Do not commit real internal dashboard URLs.
- Keep rejected files local.
- Logs must not include secrets.
