# Spec Delta

## Purpose

Lets a person browse the Atmo Router model catalog from inside the Orca panel: what models are
available, what they cost per million tokens, and how much context they accept, with sorting and
search so the cheapest, most expensive, or largest-context models are easy to find.

## ADDED Requirements

### Requirement: Fetch the model catalog

The worker SHALL fetch the account's model catalog from the Atmo Router dashboard
`/api/dashboard/catalog` endpoint using the stored session cookie, and the panel SHALL display the
returned models without making any network request itself.

#### Scenario: Catalog loads with a saved session

- **WHEN** the panel requests the catalog and a usable session cookie is stored
- **THEN** the worker returns the list of models with their pricing and limits, and the panel shows them

#### Scenario: Catalog needs a connection

- **WHEN** the panel requests the catalog and no session cookie is stored
- **THEN** the worker returns a failure whose code is `no_session` and the panel shows the connect prompt

#### Scenario: Catalog needs a user id

- **WHEN** the panel requests the catalog and no user id is configured
- **THEN** the worker returns a failure whose code is `no_user` and the panel shows the settings hint

#### Scenario: Catalog request fails upstream

- **WHEN** Atmo Router rejects the session, times out, answers a non-success status, or sends non-JSON
- **THEN** the worker returns a failure with the matching code and the panel renders that message instead of rows

### Requirement: Normalize catalog rows

The worker SHALL normalize each catalog entry into a stable row containing at least the model id,
family, effective input price per million tokens, effective output price per million tokens, context
length, and maximum output tokens, treating any numeric field Atmo omits or sends as non-finite as
zero.

#### Scenario: Complete entry

- **WHEN** Atmo Router returns an entry with id, family, input price, output price, context length and max output
- **THEN** the normalized row carries each of those values

#### Scenario: Missing numeric fields

- **WHEN** an entry omits or sends a non-numeric price, context length, or max output
- **THEN** the corresponding normalized value is zero rather than NaN or a missing field

#### Scenario: Catalog with no models

- **WHEN** Atmo Router answers with an empty model list
- **THEN** the worker returns an empty model list and the panel shows an empty-state message

### Requirement: Sort catalog models

The panel SHALL let the person order the catalog by cheapest first, most expensive first, and largest
context first, and SHALL apply the selected ordering to the displayed list.

#### Scenario: Cheapest first

- **WHEN** the person selects the cheapest ordering
- **THEN** models are listed from the lowest effective price to the highest

#### Scenario: Most expensive first

- **WHEN** the person selects the most expensive ordering
- **THEN** models are listed from the highest effective price to the lowest

#### Scenario: Largest context first

- **WHEN** the person selects the largest-context ordering
- **THEN** models are listed from the greatest context length to the smallest

### Requirement: Search catalog models

The panel SHALL let the person filter the catalog by a text query, matching case-insensitively
against the model id and family, and SHALL combine the filter with the selected ordering.

#### Scenario: Query matches

- **WHEN** the person types text that appears in a model's id or family
- **THEN** only the matching models remain, in the selected ordering

#### Scenario: Query matches nothing

- **WHEN** the person types text that matches no model
- **THEN** the panel shows an empty-state message and no rows

#### Scenario: Query cleared

- **WHEN** the person clears the search field
- **THEN** the full catalog is shown again in the selected ordering

### Requirement: Refresh the catalog on its own

The panel SHALL offer a refresh action scoped to the model catalog that refetches it without
reloading the spend or balance figures, and that refetch SHALL bypass the worker's catalog cache so
the person always sees the latest data.

#### Scenario: Refreshing only the catalog

- **WHEN** the person uses the Models refresh action
- **THEN** the worker refetches the catalog and the spend and balance figures are left as they were

#### Scenario: Refresh bypasses the cache

- **WHEN** the person uses the Models refresh action within the cache window
- **THEN** the worker calls Atmo Router again instead of returning the cached catalog

#### Scenario: Catalog busy state

- **WHEN** the catalog refetch is in flight
- **THEN** the Models refresh action is disabled until it finishes
