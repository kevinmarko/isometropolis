# City budget and disaster response (taxes, service funding, megaproject bonds, ambulances and repair crews)

Why: the player wanted a real city budget (separate residential / commercial / industrial taxes, a funding slider per
service with visible consequences, big long loans for megaprojects) and emergency services that answer more than fires
and crimes, with funding deciding how fast help arrives. Branch `feat/budget-emergency` (agent F of the city-systems
wave), cut from `main` at 608302d.

## What the player sees

- **City Hall > City Budget** (new section in `index.html`, drawn by `src/ui/budgetPanel.ts`):
  - a projected month: taxes in, extra service funding, ordinances and department budgets, bond payments, net
    (`computeBudgetProjection`, `src/sim/budgetSystem.ts`);
  - plain sentences for every visible consequence, e.g. "Parks are dry and weedy because funding is 40%. Raise Parks
    to 50% or more to green them again." (`fundingNotes`, `src/sim/budget.ts`);
  - three tax sliders (homes, shops and offices, factories), each with a "what this does" line (`taxSliderLine`);
  - six funding sliders 0-150 %: Schools, Transit, Police, Fire, Health, Parks, each with its building count, its
    monthly cost and a "what this does" line (`fundingSliderLine`);
  - four Megaproject Bonds (Grand Works, Stadium, Theme Park, Airport) with their terms, or the plain reason they are
    refused (credit floor, debt limit, 3-bond limit).
- **Taxes** (`src/sim/budget.ts`). The three sector rates are the existing `Civilization.taxPolicy`
  (`src/sim/macroFinance.ts`). Moving a sector slider creates the policy with all three rates at the old flat
  `taxRate`, so a flat-rate save migrates without a schema bump. Once a civ has a split policy:
  - zone demand uses `taxDemandPull` (in `computeDetailedRciDemand`, `src/sim/civAi.ts`): 9 % neutral, lower tax lifts
    demand with diminishing returns (at most +14), higher tax drains it faster and faster (at most -18). A flat rate
    keeps the old linear term, so AI civs are unchanged;
  - the Homes & rent need moves by `taxHappinessDelta` (at most +6, at least -12; household-weighted rate: 60 %
    residential, 25 % commercial, 15 % industrial), applied in `computeHappiness` through `applyBudgetToNeeds`;
  - tax income follows `taxRevenueFactor` (in `computeSplitTaxGoldPerTick`): fully collected up to 12 %, then
    avoidance grows, so revenue peaks at 13 % and 16 % yields only what 8 % does.
- **Service funding** (`Civilization.serviceFunding`, saved). 100 % is exactly the old behaviour. The funding effect
  is `fundingEffect(pct)` = 0.4 + 0.6 x pct / 100 (0 % 0.4, 50 % 0.7, 100 % 1, 150 % 1.3). It reaches the game through:
  - station reach and strength: `getDepartmentBudgetMult` (`src/sim/constants.ts`) multiplies the department budget by
    `serviceFundingDeptMult` (Fire & Safety: average of fire and police; Schools & Health: education and health; Roads &
    Transit: transit). That scales fire/police coverage, crime and fire suppression, school reach and lore (tech), and
    hospital reach, wherever the game already used the department budget;
  - responders (`src/sim/emergencyResponse.ts`): drive speed x effect, on-scene work rate x effect, a dispatch delay of
    (1 - work rate) x 8 s when below 1, and 1 / 2 / 3 responders per station below 50 % / normal / at 120 %+;
  - happiness: Safety (police and fire), Health and Green space (parks) needs move with the sliders;
  - visible effects below 50 %: dry, weedy park lawns (terrain vertex colour), slow police and fire response, slow
    ambulances, and with Health under 50 % civic health drops 1 every `SICKNESS_INTERVAL_TICKS` (10) ticks down to
    `SICKNESS_HEALTH_FLOOR` (30). Transit at 120 %+ runs one extra express bus or tram on every line (civAi.ts line
    spawn), pruned again when funding drops (`pruneExpressVehicles`).
  - cost: every tick the treasury pays (or saves, below 100 %) buildings x upkeep per building x (pct - 100) / 100
    (`fundingCostPerTick`; per-building upkeep in `SERVICE_FUNDING_DEFS`, transit counted per line).
- **Megaproject Bonds** (`src/sim/finance.ts`, new tier `grand_megaproject`, `MunicipalBond.project` saved). Need a
  credit rating of `MEGAPROJECT_CREDIT_FLOOR` ('A') or better; all bond debt still owed plus the new repayment must stay
  under `megaprojectDebtCap` (3000 + 80 ticks of tax income); they count toward the usual 3-bond limit and pay down like
  every bond. The three old tiers are untouched (only `issueBond('grand_megaproject')` routes to the new path).
- **New incidents** (`src/sim/incidents.ts`), each with a chronicle line on start, on resolution and on give-up, a
  Gazette headline (`civicHazardHeadlines`), an inspector badge (`src/ui/hud.ts`), a minimap colour and 3D effects:
  - `blackout` (power cut) at a powered building: costs 0.25 gold x severity a tick while unanswered, grows every 12
    ticks; answered by a `repair_crew` from a Power Plant, Substation, Water Tower or Town Hall.
  - `flood` at a lowland (elevation <= 1) building next to water: damages the building (never below 30 % hp) and shop
    stock, grows every 10 ticks, three times as likely while a storm surge has flooded tiles; answered by a
    `repair_crew`.
  - `medical` at a home or shop: answered by the Ambulance (`medic_cart`) from a Hospital. Unanswered for 26 + 4 x
    severity ticks it ends with civic health - severity and a line saying to build a Hospital or raise Health funding.
  - serious fires (severity 2+) also get an ambulance standing by when a Hospital is in range (`CityIncident.supportId`).
- **Repair crew** (`repair_crew`, new `UnitRole`): municipal vehicle (`isMunicipalVehicleRole`), never combat, not a
  citizen, spawned on demand by the dispatcher (no idle fleet), parked at its depot when idle, followable
  (`followCam.ts`), orange minimap dot.

## Rates and limits

| Rule | Value |
|---|---|
| Tax bounds (`TAX_RATE_MIN` / `TAX_RATE_MAX`) | 4 % .. 16 % (the bounds the game already used) |
| Demand pull (`TAX_DEMAND_MAX_LIFT` / `_DRAIN`) | +14 / -18 |
| Homes & rent from tax (`TAX_HAPPINESS_MAX_LIFT` / `_DROP`) | +6 / -12 |
| Full collection up to (`TAX_FULL_COLLECTION_RATE`) | 12 %; factor 1 / (1 + ((r - 12) / 4)^2) above |
| Funding range / step (`FUNDING_MIN_PCT`..`FUNDING_MAX_PCT`, `FUNDING_STEP_PCT`) | 0 .. 150 %, slider step 5 |
| Visible problems below (`FUNDING_LOW_PCT`) | 50 % |
| Express transit at (`EXPRESS_TRANSIT_PCT`) | 120 %, +1 vehicle per bus / tram line |
| Upkeep per building at 100 % (`SERVICE_FUNDING_DEFS`) | schools 1.2, transit 1.0 per line, police 1.4, fire 1.4, health 1.6, parks 0.3 gold/tick |
| Max dispatch delay (`DISPATCH_DELAY_MAX_SEC`) | 8 real seconds (at 0 % funding: 4.8 s) |
| Megaproject Bonds (`MEGAPROJECT_BOND_PROJECTS`) | Grand Works 2500 / 150 t, Stadium 3500 / 180 t, Theme Park 4000 / 200 t, Airport 5000 / 240 t; base rate 9 % plus the usual credit and macro bumps |
| Credit floor / debt cap | 'A'; 3000 + 80 x tax gold per tick |
| Hazard warm-up / era (`HAZARD_CFG`) | 120 ticks, Age II+ |
| Max live at once | blackout 2, flood 2, medical 3 |
| Cooldown after a start | blackout 36, flood 48, medical 18 ticks |
| Base chance per scan visit | blackout 0.00001 x (2 - Water & Power budget mult), flood 0.0002 (x3 in a storm surge), medical 0.00003 x (1.6 - 0.6 x hospital strength) x (2 - Health effect) |
| Min population | blackout 40, medical 60 |
| Give up after | blackout 55, flood 60, medical 26 ticks, + 4 per severity |
| On-scene work (`responseSeconds`) | blackout 8 + 3 x severity, flood 9 + 3 x severity, medical 3 + 2 x severity seconds, / work rate |
| Scan | 16 rows per tick (`HAZARD_CFG.scanRowsPerTick`) |

How often hazards happen in a real city was not measured (the chances are first guesses; see Known limits).

## Crisis switches

- `blackout` needs both `powerGrid` and `disasters` on; `flood` and `medical` need `disasters`
  (`civicHazardAllowed`). Every gate is checked before the scan, so with them off nothing in the hazard code runs.
- Switching `disasters` off stands every live blackout, flood and medical call down at once; switching `powerGrid` off
  stands blackouts down (`standDownCivicHazards`, called from `WorldState.setCrisisSettings`). Headlines are gated the
  same way.
- Crimes are not gated by `disasters` (unchanged from before; only fires were).

## Determinism and saves

- Hazard rolls hash the tick and tile (`hazardRoll`); responders spawned for hazards (and for fire / police at a funding
  other than 100 %) take their animation phase from the incident id. Neither touches `ctx.rng`, so the random stream
  other systems draw from is the same with or without the hazards (asserted).
- Saved: `Civilization.serviceFunding` (optional; old saves load as undefined = all 100 %, normalised and clamped on
  load), `MunicipalBond.project` and the `grand_megaproject` tier. Both save paths: civs are written whole by
  `serialize()`, and `toSnapshot()` / `restoreFromSnapshot()` clone / normalise `serviceFunding`. No `schemaRevision`
  bump. Undo restores funding along with everything else (it is not preserved across undo like crisis settings).
- Transient: the new incidents (like all incidents), `CityIncident.supportId` / `waitSec`, the park dryness step
  (`getParkDrynessBucket`, module state set each tick from the saved funding), the building counts.
- Default games: a civ without sliders pays nothing extra, responds at exactly the old speed (multipliers are exactly 1
  and the old code path runs), and AI civs (flat tax) keep the old demand term and tax income.

## Rendering

- Park lawns: `groundColor` in `src/render3d/terrain3d.ts` mixes straw, bare dirt and dark weed tufts into the lawn by
  dryness step 1..4; `tileSig` (`src/render3d/renderer3d.ts`) adds the step for park tiles and the budget tick marks the
  civ's parks dirty when the step changes. Vertex colour only, no new meshes or draw calls.
- Incident effects in the existing two instanced particle batches (`src/render3d/dynamic/incidentFx.ts`, pure plan in
  `planHazardFx` / `hazardIntensity` / `blackoutFlicker`, `incidentFxLogic.ts`): flood = teal water sheet and core over
  the lot and street plus expanding ripple rings; blackout = dark patch (stronger at night), lights stuttering back,
  sparks at the roof corner, amber job lamp; medical = small hovering white disc with a red cross, red glow and ground
  ring. No new draw calls.
- Sirens: the repair crew is a new shared-pool archetype `repair_crew` (orange utility truck, white cab, boom and
  bucket, cable drum; `buildRepairCrew` in `models.ts`, 12 instances, headlights in `vehicleLights.ts`) with an amber
  light bar whose halves sit in the two strobe bands (3.2 and 3.95) so they flash alternately; the Ambulance's and the
  fire engine's blue half moved to the antiphase band (3.95), so their bars now alternate red / blue like the police
  car's. Strobe emission is `2.6 x pulse x mix(0.6, 1.4, night)`, so brighter at night. Medic carts and fire engines
  still flash while idle (as before); only police cars switch to the lit bar when answering a call.
- `ARCHETYPE_IDS` grew from 83 to 84; the three tests that pin the count were bumped
  (`r2_people_miracles_render`, `streetLife`, `tourismVehiclesAndOverlays`).

## Tests

- `src/__tests__/budget.test.ts` (20): tax curves and bounds, Laffer shape, split tax income, flat-rate migration,
  demand and happiness moves within bounds, funding effect / department multiplier / cost / clamps, visible effects
  below 50 % (dry park look, repaint, `tileSig` change, notes, slower police), funding charged to the treasury,
  express transit, bond tiers unchanged, credit floor (BBB refused, civic bond still allowed), megaproject issue, debt
  cap, compact and snapshot round trips, old save without funding.
- `src/__tests__/emergencyResponse.test.ts` (14): each kind reached by the right responder and resolved, ambulance at
  a serious fire, uncovered hazard gives up with a penalty, Health funding 150 % resolves faster than 30 % in two
  otherwise identical worlds, Water & Power budget speeds repair crews, default funding = old speed, the scan starts
  each kind without touching `ctx.rng`, disasters off = no hazards and an identical `serialize()`, power grid off,
  stand-down, warm-up / cap / cooldown, pure FX plans, minimap colours.
- `src/__tests__/repairCrewRole.test.ts` (5): municipal and not combat, responder mapping, not a citizen, save / load
  (compact and snapshot), model and strobe bands, ambulance / fire engine bars alternate.
- None is in `HEAVY_TESTS` (each file ran in under 4 s here).

## Playtest

Not done (agents do not run the dev server). Wanted shots: see the hand-off. `window.__isoDebug.startHazard(kind, x, y,
severity)` starts a blackout, flood or medical call; `window.__isoDebug.fund(id, pct)` sets a funding slider.

## Known limits

- Hazard frequency in a real city is not measured; the base chances are first guesses and may need tuning after a
  playtest.
- The visuals (park tint, hazard effects, new truck, alternating bars) are unit-tested as plans and geometry only; not
  looked at in the browser.
- Tax bounds stay 4..16 % (the rest of the game clamps there); the brief's "0..max" was not taken literally.
- Express vehicles above `MAX_TRANSIT_FLEET` are allowed (fleet 12 + 1); the City Hall line card still shows `n/12`.
- The repair crew has no slider of its own; it follows the Water & Power department budget.
- Ambulances and fire engines flash while idle (as before); only police cars have a dark-bar patrol model.
- Funding sliders are not preserved across undo (unlike crisis settings).
