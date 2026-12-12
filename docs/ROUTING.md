# Routing engine roadmap

Status: current UI supports OSRM driving routes only.

## Provider strategy

Keep the UI-facing route result normalized to distance, duration and GeoJSON geometry. Introduce a provider interface before adding more routing engines:

- OSRM: driving profile; current implementation and public demo endpoint.
- Valhalla: driving, walking and cycling profiles; preferred next provider for multi-modal routing.
- GraphHopper: alternative hosted/self-hosted engine; profile availability depends on the configured graph and license/plan.

Do not send walking or cycling requests to the current OSRM driving endpoint and label them as those modes.

## Planned normalized request

- origin and destination coordinates
- profile: driving, walking or cycling
- optional avoidances and route preference
- abort signal

## Planned normalized response

- selected geometry
- distance in meters
- duration in seconds
- ordered maneuvers with instruction, street name, distance and duration
- optional alternatives and provider attribution

## Next implementation steps

1. Add RouteProfile and RouteProvider types.
2. Implement a Valhalla adapter behind VITE_VALHALLA_URL.
3. Add a route-mode selector only after the provider is configured and health-checked.
4. Normalize Valhalla maneuvers and add tests for geometry, units, empty routes and provider errors.
5. Add route alternatives, rerouting and offline routing as separate milestones.

## Operations

Public OSRM demo infrastructure is not a production SLA. For production, use a suitable provider or operate routing infrastructure from an appropriately licensed OSM extract. Monitor request volume, latency, error rate and data freshness.
