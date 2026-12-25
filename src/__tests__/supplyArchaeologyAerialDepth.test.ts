import { describe, expect, it } from 'vitest';
import { AERIAL_MODE_SPECS, evaluateAerialTransitNetwork } from '../sim/aerialTransit.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { coalSaleForPolicy, oilSaleForPolicy } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { startCityEvent, stepEventsTick } from '../sim/events.ts';
import { slotArtifactInWorld } from '../sim/tourism.ts';

describe('Wave 3 Pillar 6: Spatial Supply Chains, Active Archaeology & Aerial Transit Parity', () => {
  it('enforces hub reach & finite supplier capacity plus Coal/Oil Reserve vs Export policies', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();

    // Place 1 distant farm (capacity 4) and 1 processor beyond direct reach (dx = 40 > 24), no warehouse
    const farm = w.tiles[20][10];
    farm.ownerCivId = civ.id;
    farm.structure = 'farm';
    farm.buildProgress = 100;
    farm.level = 1;
    w.tiles[20][11].ownerCivId = civ.id;
    w.tiles[20][11].structure = 'road';
    w.tiles[20][11].buildProgress = 100;

    const mill = w.tiles[20][50];
    mill.ownerCivId = civ.id;
    mill.structure = 'food_plant';
    mill.buildProgress = 100;
    mill.level = 1;
    w.tiles[20][51].ownerCivId = civ.id;
    w.tiles[20][51].structure = 'road';
    w.tiles[20][51].buildProgress = 100;

    // One street past all of them: goods only travel where freight can go
    const street = w.tiles[21].slice(10, 52);
    for (const t of street) {
      t.ownerCivId = civ.id;
      t.structure = 'road';
      t.buildProgress = 100;
    }

    const owned = [farm, w.tiles[20][11], mill, w.tiles[20][51], ...street];
    const noHub = evaluateBusinessEcosystem(w.tiles, civ, owned).report;
    expect(noHub.outOfReachCount).toBeGreaterThanOrEqual(1);
    expect(noHub.hubRelayedCount).toBe(0);

    // Add a logistics_hub within reach of both (dx=20 to farm <=34, dx=20 to mill <=34)
    const hub = w.tiles[20][30];
    hub.ownerCivId = civ.id;
    hub.structure = 'logistics_hub';
    hub.buildProgress = 100;
    w.tiles[20][31].ownerCivId = civ.id;
    w.tiles[20][31].structure = 'road';
    w.tiles[20][31].buildProgress = 100;
    owned.push(hub, w.tiles[20][31]);

    const withHub = evaluateBusinessEcosystem(w.tiles, civ, owned).report;
    expect(withHub.hubRelayedCount).toBeGreaterThanOrEqual(1);
    expect(withHub.outOfReachCount).toBe(0);

    // Verify finite supplier capacity blocks unlimited shoppers when supplierRemaining hits 0
    for (let k = 0; k < 6; k++) {
      const shop = w.tiles[22][10 + k * 2];
      shop.ownerCivId = civ.id;
      shop.structure = 'market';
      shop.buildProgress = 100;
      const sr = w.tiles[23][10 + k * 2];
      sr.ownerCivId = civ.id;
      sr.structure = 'road';
      sr.buildProgress = 100;
      owned.push(shop, sr);
    }
    const capped = evaluateBusinessEcosystem(w.tiles, civ, owned).report;
    expect(capped.capacityShortfallCount).toBeGreaterThan(0);

    // Coal & Oil Reserve vs Balanced vs Export policies
    expect(coalSaleForPolicy(35, 'balanced').tons).toBe(0); // Respects 40t floor
    expect(coalSaleForPolicy(80, 'reserve').tons).toBe(0);
    expect(coalSaleForPolicy(80, 'export').tons).toBeGreaterThan(coalSaleForPolicy(80, 'balanced').tons);
    expect(oilSaleForPolicy(35, false, 'balanced').tons).toBe(0);
    expect(oilSaleForPolicy(80, false, 'export').gold).toBeGreaterThan(0);

    w.setResourceTradePolicy('coal', 'reserve');
    w.setResourceTradePolicy('oil', 'balanced');
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.getChosenCiv().coalTradePolicy).toBe('reserve');
    expect(loaded.getChosenCiv().oilTradePolicy).toBe('balanced');
  });

  it('supports Fund Dig vs Preserve Archaeological Park, Blockbuster Exhibitions & Diplomatic Relic Swaps', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    civ.gold = 500;
    civ.era = 3;

    // Claimed tile adjacent to ancient ruins
    w.tiles[20][20].ownerCivId = civ.id;
    w.tiles[20][20].structure = 'museum';
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][20].powered = true;
    w.tiles[20][20].roadConnected = true;

    const r1 = w.tiles[20][22];
    r1.structure = 'ruins';
    r1.ownerCivId = civ.id;
    r1.excavated = false;

    const digRes = w.fundRuinsDig(22, 20);
    expect(digRes.ok).toBe(true);
    expect(digRes.knowledgeGain).toBe(15);
    expect(r1.excavated).toBe(true);
    expect(civ.archaeology?.artifacts.length).toBeGreaterThanOrEqual(1);

    const r2 = w.tiles[20][24];
    r2.structure = 'ruins';
    r2.ownerCivId = civ.id;
    const parkRes = w.preserveArchaeologicalPark(24, 20);
    expect(parkRes.ok).toBe(true);
    expect(r2.ruinKind).toBe('archaeological_park');
    expect(r2.historic).toBe(true);

    // Prepare Diplomatic Relic Swap that completes a 2-of-theme museum set
    const playerArt = civ.archaeology!.artifacts[0];
    playerArt.theme = 'ancient_solar';
    civ.archaeology!.artifacts = [
      playerArt,
      {
        id: 'spare-swap',
        name: 'Aureate Compass',
        theme: 'sunken_maritime',
        source: 'ruins',
        discoveredTick: 1,
      },
    ];
    rival.archaeology = {
      artifacts: [
        {
          id: 'rival-solar',
          name: 'Helios Diadem',
          theme: 'ancient_solar',
          source: 'ruins',
          discoveredTick: 1,
        },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
      tunnelTilesExcavated: 0,
      lastTunnelArtifactTileCount: 0,
    };
    civ.diplomacyStandings = {
      [rival.id]: {
        otherCivId: rival.id,
        trust: 60,
        tier: 'cordial',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Cordial',
      },
    };
    rival.diplomacyStandings = {
      [civ.id]: {
        otherCivId: civ.id,
        trust: 60,
        tier: 'cordial',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Cordial',
      },
    };

    const swapRes = w.swapDiplomaticRelic(rival.id, 'spare-swap', 'rival-solar');
    expect(swapRes.ok).toBe(true);
    expect(slotArtifactInWorld(w, civ.id, playerArt.id, 20, 20)).toBe(true);
    expect(slotArtifactInWorld(w, civ.id, 'rival-solar', 20, 20)).toBe(true);
    expect(civ.archaeology?.activeSetCount).toBeGreaterThanOrEqual(1);

    // Exhibition on set-active museum launches as a Blockbuster Exhibition
    civ.population = 120;
    startCityEvent(w, 'exhibition', w.tiles[20][20]);
    stepEventsTick(w);
    const ex = w.events.find((e) => e.kind === 'exhibition' && e.x === 20 && e.y === 20);
    expect(ex?.isBlockbuster).toBe(true);
    expect(ex?.exhibitionTheme).toBe('ancient_solar');

    // Compact save/load preserves preserved archaeological_park
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[20][24].ruinKind).toBe('archaeological_park');
  });

  it('gives Aerial Transit mode physics, storm wind-holds, destination tourism, and Transit Manager controls', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.gold = 2000;

    // Two gondolas: one in empty plains, one anchored by a Wonder + Summit
    const placeStations = (x1: number, y1: number, x2: number, y2: number, st: 'gondola_station' | 'funicular_station') => {
      for (const [x, y, elev] of [
        [x1, y1, 1],
        [x2, y2, 4],
      ] as const) {
        const t = w.tiles[y][x];
        t.ownerCivId = civ.id;
        t.terrain = 'grass';
        t.elevation = elev as 1 | 4;
        t.structure = st;
        t.buildProgress = 100;
        t.powered = true;
      }
    };
    placeStations(10, 10, 16, 10, 'gondola_station');
    placeStations(40, 40, 46, 40, 'gondola_station');
    placeStations(60, 60, 66, 60, 'funicular_station');

    // Anchor destination next to 2nd gondola
    const wonder = w.tiles[42][46];
    wonder.ownerCivId = civ.id;
    wonder.structure = 'wonder';
    wonder.buildProgress = 100;

    w.aerialLines = [
      {
        id: 'g-plain',
        ownerCivId: civ.id,
        kind: 'gondola',
        name: 'Plains Line',
        color: '#ea580c',
        from: { x: 10, y: 10 },
        to: { x: 16, y: 10 },
        pylons: [],
        cabins: 6,
      },
      {
        id: 'g-wonder',
        ownerCivId: civ.id,
        kind: 'gondola',
        name: 'Summit Wonder Line',
        color: '#0284c7',
        from: { x: 40, y: 40 },
        to: { x: 46, y: 40 },
        pylons: [],
        cabins: 6,
      },
      {
        id: 'f-ridge',
        ownerCivId: civ.id,
        kind: 'funicular',
        name: 'Ridge Funicular',
        color: '#b91c1c',
        from: { x: 60, y: 60 },
        to: { x: 66, y: 60 },
        pylons: [],
        cabins: 2,
      },
    ];

    evaluateAerialTransitNetwork(w);
    const plainLine = w.aerialLines[0];
    const wonderLine = w.aerialLines[1];
    expect((wonderLine.destinationScore ?? 0)).toBeGreaterThan(plainLine.destinationScore ?? 0);
    expect((wonderLine.dailyTourists ?? 0)).toBeGreaterThan(plainLine.dailyTourists ?? 0);

    // Storm over both wonderLine and funicular pauses gondola (windHold) while funicular stays operational
    w.weather = [
      { id: 1, type: 'storm', x: 43, y: 40, vx: 0, vy: 0, radius: 5, duration: 10, maxDuration: 10 },
      { id: 2, type: 'storm', x: 63, y: 60, vx: 0, vy: 0, radius: 5, duration: 10, maxDuration: 10 },
    ];
    evaluateAerialTransitNetwork(w);
    expect(wonderLine.windHold).toBe(true);
    expect(wonderLine.dailyTourists).toBe(0);
    expect(w.aerialLines[2].windHold).toBe(false);

    // Transit Manager controls: cabins clamped to mode spec, fareTier, upgrade capacity, delete & persistence
    w.weather = [];
    expect(w.updateAerialLine('g-plain', { cabins: 99, fareTier: 'premium', name: 'Sky Express' })).toBe(true);
    expect(plainLine.cabins).toBe(AERIAL_MODE_SPECS.gondola.maxCabins);
    expect(plainLine.fareTier).toBe('premium');
    expect(plainLine.name).toBe('Sky Express');

    const up = w.upgradeAerialLineCapacity('g-plain');
    expect(up.ok).toBe(true);
    expect(plainLine.capacityLevel).toBe(2);

    const loaded = WorldState.deserialize(w.serialize());
    const savedLine = loaded.aerialLines.find((l) => l.id === 'g-plain');
    expect(savedLine?.fareTier).toBe('premium');
    expect(savedLine?.capacityLevel).toBe(2);

    expect(w.deleteAerialLine('g-plain')).toBe(true);
    expect(w.aerialLines.some((l) => l.id === 'g-plain')).toBe(false);
  });
});
