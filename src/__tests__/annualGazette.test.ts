import { describe, expect, it } from 'vitest';
import {
  buildAnnualGazetteReport,
  renderAnnualGazetteCardHtml,
} from '../sim/annualGazette.ts';
import type { CityHistoryLog, CityHistoryMarker, CityHistorySample } from '../sim/history.ts';
import type {
  Civilization,
  DistrictNeighborhoodReport,
  EmergentDistrictTrait,
  TransitLine,
  WorldContext,
} from '../types.ts';

function makeSample(overrides: Partial<CityHistorySample> = {}): CityHistorySample {
  return {
    tick: 12,
    paceYear: 1,
    paceMonth: 1,
    population: 500,
    housingCap: 700,
    jobs: 320,
    modalCarPct: 60,
    modalTransitPct: 20,
    modalActivePct: 20,
    treasury: 1000,
    taxIncome: 40,
    tradeTourismIncome: 15,
    totalExpenses: 45,
    netCashflow: 10,
    carbonEmissions: 2,
    seaLevelRise: 0.4,
    happiness: 72,
    faith: 50,
    maxFaith: 100,
    ...overrides,
  };
}

function makeDistrictReport(
  overrides: Partial<DistrictNeighborhoodReport> = {}
): DistrictNeighborhoodReport {
  return {
    districtId: 1,
    districtName: 'Old Harbor',
    status: 'balanced',
    avgBuildingAgeYears: 14,
    heritageScore: 55,
    historicLotCount: 3,
    blightPct: 0,
    affordabilityPct: 70,
    tourismHeritageMult: 1.1,
    laborStaffingMult: 1.0,
    identityBuildings: 10,
    homeCount: 6,
    emergentTraits: [],
    ...overrides,
  };
}

function makeTransitLine(overrides: Partial<TransitLine> = {}): TransitLine {
  return {
    id: 'line-a',
    civId: 1,
    from: { x: 1, y: 1 },
    to: { x: 8, y: 8 },
    mode: 'tram',
    riders: 120,
    ...overrides,
  };
}

function makeCiv(overrides: Partial<Civilization> = {}): Civilization {
  return {
    id: 1,
    name: 'Aurelia',
    color: '#3b82f6',
    accentColor: '#93c5fd',
    era: 2,
    isAlive: true,
    capital: { x: 10, y: 10 },
    cities: [{ x: 10, y: 10 }],
    food: 100,
    wood: 100,
    stone: 100,
    gold: 2450,
    knowledge: 50,
    educationLevel: 50,
    health: 75,
    residents: 1000,
    population: 1000,
    housingCap: 1500,
    doctrine: 'balanced',
    autoBuild: false,
    rallyPoint: null,
    avatarUnitId: null,
    wonderBuilt: false,
    taxRate: 9,
    ordinances: {
      transit_subsidy: false,
      clean_air: false,
      night_markets: false,
      free_clinics: false,
      zero_waste: false,
      congestion_pricing: false,
      green_roof_mandate: false,
      nightlife_24h: false,
      historic_zone: false,
      seismic_code: false,
    },
    relations: {},
    ...overrides,
  };
}

function makeWorld(
  overrides: {
    paceYear?: number;
    worldName?: string;
    season?: WorldContext['season'];
    civs?: Civilization[];
    chosenCivId?: number;
    transitLines?: TransitLine[];
    cityHistory?: CityHistoryLog;
  } = {}
): WorldContext {
  const civs = overrides.civs ?? [makeCiv()];
  const chosenCivId = overrides.chosenCivId ?? civs[0]?.id ?? 1;
  return {
    worldName: overrides.worldName ?? 'Suncrest Basin',
    paceYear: overrides.paceYear ?? 5,
    season: overrides.season ?? 'Autumn',
    chosenCivId,
    civs,
    transitLines: overrides.transitLines ?? [],
    cityHistory: overrides.cityHistory,
    getCiv: (id: number | null) => civs.find((c) => c.id === id),
  } as unknown as WorldContext;
}

describe('annualGazette', () => {
  it('summarizes multi-year history, markers, transit tie-breaks, and emergent district traits deterministically', () => {
    const techTrait: EmergentDistrictTrait = {
      id: 'tech_hub',
      label: 'Tech Hub',
      icon: '💻',
      strength: 80,
      proSummary: '+12% Office Yield',
      conSummary: '+20 Housing Pressure',
    };
    const heritageTrait: EmergentDistrictTrait = {
      id: 'historic_quarter',
      label: 'Historic Quarter',
      icon: '🏛️',
      strength: 75,
      proSummary: '+12% Tourism',
      conSummary: '+14 Housing Pressure',
    };

    const civ = makeCiv({
      id: 1,
      name: 'Valeria',
      era: 3,
      population: 1450,
      gold: 3820.6,
      neighborhoodReport: {
        civId: 1,
        avgBuildingAgeYears: 18,
        heritageScore: 60,
        historicLotCount: 5,
        blightPct: 0,
        affordabilityPct: 68,
        tourismHeritageMult: 1.15,
        laborStaffingMult: 1.05,
        districtReports: [
          makeDistrictReport({
            districtId: 10,
            districtName: 'Plain Suburb',
            identityBuildings: 99,
            emergentTraits: [],
          }),
          makeDistrictReport({
            districtId: 2,
            districtName: 'Zeta Innovation',
            identityBuildings: 20,
            emergentTraits: [techTrait],
          }),
          makeDistrictReport({
            districtId: 3,
            districtName: 'Alpha Innovation',
            identityBuildings: 20,
            emergentTraits: [heritageTrait],
          }),
        ],
      },
      demographics: {
        youth: 300,
        workingAge: 900,
        seniors: 250,
        youthSharePct: 21,
        workingSharePct: 62,
        seniorSharePct: 17,
        avgCohortAgeYears: 36,
        schoolDemandFactor: 1,
        seniorCareDemandFactor: 1,
        hospitalAccessPct: 80,
        parkAccessPct: 75,
        transitAccessPct: 70,
        pensionCostGold: 0,
        netPensionBalanceGold: 0,
        districtCohorts: [
          {
            districtId: 10,
            districtName: 'Plain Suburb',
            population: 900,
            cohorts: { youth: 200, workingAge: 550, seniors: 150 },
            seniorSharePct: 17,
            avgCohortAgeYears: 35,
            schoolDemandFactor: 1,
            seniorCareDemandFactor: 1,
            hospitalAccessPct: 70,
            parkAccessPct: 60,
            transitAccessPct: 50,
          },
          {
            districtId: 2,
            districtName: 'Zeta Innovation',
            population: 400,
            cohorts: { youth: 80, workingAge: 260, seniors: 60 },
            seniorSharePct: 15,
            avgCohortAgeYears: 33,
            schoolDemandFactor: 1,
            seniorCareDemandFactor: 1,
            hospitalAccessPct: 85,
            parkAccessPct: 80,
            transitAccessPct: 80,
          },
          {
            districtId: 3,
            districtName: 'Alpha Innovation',
            population: 400,
            cohorts: { youth: 80, workingAge: 260, seniors: 60 },
            seniorSharePct: 15,
            avgCohortAgeYears: 33,
            schoolDemandFactor: 1,
            seniorCareDemandFactor: 1,
            hospitalAccessPct: 85,
            parkAccessPct: 80,
            transitAccessPct: 80,
          },
        ],
      },
    });

    const markers: CityHistoryMarker[] = [
      { tick: 40, paceYear: 3, label: 'Old Bridge Opened', category: 'project' },
      { tick: 90, paceYear: 4, label: 'Transit Subsidy Enacted', category: 'policy' },
      { tick: 110, paceYear: 5, label: 'Central Metro Completed', category: 'project' },
      { tick: 115, paceYear: 5, label: 'University Founded', category: 'milestone' },
      { tick: 120, paceYear: 5, label: 'Metropolis Era', category: 'era' },
    ];

    const cityHistory: CityHistoryLog = {
      version: 1,
      samples: [
        makeSample({ tick: 60, paceYear: 3, population: 800, happiness: 68 }),
        makeSample({ tick: 96, paceYear: 4, population: 1100, happiness: 74 }),
        makeSample({
          tick: 120,
          paceYear: 5,
          population: 1450,
          happiness: 81,
          netCashflow: 18.46,
          modalTransitPct: 29.6,
          modalActivePct: 24.4,
        }),
      ],
      markers,
      lastSampleTick: 120,
      lastSamplePaceYear: 5,
    };

    const transitLines: TransitLine[] = [
      makeTransitLine({ id: 'rival-1', civId: 99, name: 'Rival Express', riders: 9999 }),
      makeTransitLine({ id: 'line-z', civId: 1, name: undefined, mode: 'metro', riders: 320 }),
      makeTransitLine({ id: 'line-b', civId: 1, name: 'Blue Tram', mode: 'tram', riders: 320 }),
      makeTransitLine({ id: 'line-0', civId: 1, name: 'Idle Bus', mode: 'bus', riders: 0 }),
    ];

    const reportA = buildAnnualGazetteReport(
      makeWorld({ paceYear: 5, season: 'Winter', civs: [civ], transitLines, cityHistory })
    );
    const reportB = buildAnnualGazetteReport(
      makeWorld({
        paceYear: 5,
        season: 'Winter',
        civs: [
          makeCiv({
            ...civ,
            neighborhoodReport: {
              ...civ.neighborhoodReport!,
              districtReports: [...civ.neighborhoodReport!.districtReports].reverse(),
            },
          }),
        ],
        transitLines: [...transitLines].reverse(),
        cityHistory,
      })
    );

    expect(reportA).toEqual(reportB);
    expect(reportA.paceYear).toBe(5);
    expect(reportA.worldName).toBe('Suncrest Basin');
    expect(reportA.civName).toBe('Valeria');
    expect(reportA.era).toBe(3);
    expect(reportA.season).toBe('Winter');
    expect(reportA.population).toBe(1450);
    expect(reportA.populationDelta).toBe(350);
    expect(reportA.treasury).toBe(3821);
    expect(reportA.netCashflow).toBe(18.5);
    expect(reportA.happiness).toBe(81);
    expect(reportA.happinessDelta).toBe(7);
    expect(reportA.transitSharePct).toBe(30);
    expect(reportA.activeSharePct).toBe(24);
    expect(reportA.busiestLineName).toBe('Blue Tram');
    expect(reportA.busiestLineRiders).toBe(320);
    expect(reportA.topDistrictName).toBe('Alpha Innovation');
    expect(reportA.topDistrictTrait).toBe('🏛️ Historic Quarter');
    expect(reportA.headline).toBe('Valeria Booms by +350 Residents');
    expect(reportA.yearMarkers).toEqual([
      'Metropolis Era (Yr 5)',
      'University Founded (Yr 5)',
      'Central Metro Completed (Yr 5)',
    ]);
    expect(reportA.highlights.length).toBe(4);
    expect(reportA.highlights[0]).toContain('+350');
    expect(reportA.highlights[1]).toContain('Blue Tram');
    expect(reportA.highlights[2]).toContain('Alpha Innovation');
    expect(reportA.highlights[3]).toContain('Metropolis Era (Yr 5)');
  });

  it('uses mode fallback name for unnamed busiest transit line and falls back to largest traitless district', () => {
    const civ = makeCiv({
      population: 600,
      neighborhoodReport: {
        civId: 1,
        avgBuildingAgeYears: 5,
        heritageScore: 10,
        historicLotCount: 0,
        blightPct: 0,
        affordabilityPct: 80,
        tourismHeritageMult: 1,
        laborStaffingMult: 1,
        districtReports: [
          makeDistrictReport({ districtId: 1, districtName: 'Small Ward', identityBuildings: 4, emergentTraits: [] }),
          makeDistrictReport({ districtId: 2, districtName: 'Grand Ward', identityBuildings: 22, emergentTraits: [] }),
        ],
      },
    });
    const report = buildAnnualGazetteReport(
      makeWorld({
        paceYear: 2,
        civs: [civ],
        transitLines: [makeTransitLine({ id: 'm1', civId: 1, mode: 'metro', name: undefined, riders: 88 })],
      })
    );
    expect(report.busiestLineName).toBe('metro line');
    expect(report.busiestLineRiders).toBe(88);
    expect(report.topDistrictName).toBe('Grand Ward');
    expect(report.topDistrictTrait).toBeNull();
  });

  it('evaluates all 5 headline branches in priority order', () => {
    const run = (sample: Partial<CityHistorySample>, popNow: number, prevPop = 500) => {
      const civ = makeCiv({ name: 'Novia', population: popNow });
      const cityHistory: CityHistoryLog = {
        version: 1,
        samples: [
          makeSample({ tick: 12, paceYear: 1, population: prevPop, happiness: 70 }),
          makeSample({ tick: 24, paceYear: 2, population: popNow, ...sample }),
        ],
        markers: [],
        lastSampleTick: 24,
        lastSamplePaceYear: 2,
      };
      return buildAnnualGazetteReport(makeWorld({ paceYear: 2, civs: [civ], cityHistory }));
    };

    // 1. Boom beats transit, deficit, and high happiness
    expect(
      run({ modalTransitPct: 45, netCashflow: -12, happiness: 92 }, 750, 500).headline
    ).toBe('Novia Booms by +250 Residents');

    // 2. Transit beats deficit and high happiness
    expect(
      run({ modalTransitPct: 35, netCashflow: -12, happiness: 92 }, 700, 500).headline
    ).toBe('Transit Carries 35% of Novia Commuters');

    // 3. Deficit beats high happiness
    expect(
      run({ modalTransitPct: 20, netCashflow: -5.1, happiness: 92 }, 550, 500).headline
    ).toBe('City Hall Navigates Tight Year (-5.1🪙/t)');

    // 4. High morale
    expect(
      run({ modalTransitPct: 20, netCashflow: -5, happiness: 85 }, 550, 500).headline
    ).toBe('Citizen Spirits Soar at 85% Across Novia');

    // 5. Steady default
    expect(
      run({ modalTransitPct: 34, netCashflow: 4, happiness: 84 }, 550, 500).headline
    ).toBe('Year 2 Edition: Steady Growth in Novia');
  });

  it('uses samples[0] as prev when multiple samples share paceYear and handles fresh/empty worlds with zero NaN', () => {
    const sameYearHistory: CityHistoryLog = {
      version: 1,
      samples: [
        makeSample({ tick: 12, paceYear: 1, population: 100, happiness: 65 }),
        makeSample({ tick: 24, paceYear: 1, population: 140, happiness: 71 }),
      ],
      markers: [],
      lastSampleTick: 24,
      lastSamplePaceYear: 1,
    };
    const sameYear = buildAnnualGazetteReport(
      makeWorld({ paceYear: 1, civs: [makeCiv({ population: 140 })], cityHistory: sameYearHistory })
    );
    expect(sameYear.populationDelta).toBe(40);
    expect(sameYear.happinessDelta).toBe(6);

    const fresh = buildAnnualGazetteReport(
      makeWorld({
        paceYear: 1,
        civs: [makeCiv({ population: 0, gold: 0 })],
        transitLines: [],
        cityHistory: undefined,
      })
    );
    expect(fresh.population).toBe(0);
    expect(fresh.populationDelta).toBe(0);
    expect(fresh.treasury).toBe(0);
    expect(fresh.netCashflow).toBe(0);
    expect(fresh.happiness).toBe(70);
    expect(fresh.happinessDelta).toBe(0);
    expect(fresh.transitSharePct).toBe(0);
    expect(fresh.activeSharePct).toBe(0);
    expect(fresh.busiestLineName).toBeNull();
    expect(fresh.busiestLineRiders).toBe(0);
    expect(fresh.topDistrictName).toBeNull();
    expect(fresh.topDistrictTrait).toBeNull();
    expect(fresh.yearMarkers).toEqual([]);
    expect(fresh.highlights.length).toBeGreaterThanOrEqual(3);
    expect(fresh.highlights.length).toBeLessThanOrEqual(4);

    const nanReport = buildAnnualGazetteReport(
      makeWorld({
        paceYear: Number.NaN,
        civs: [makeCiv({ population: Number.NaN, gold: Number.POSITIVE_INFINITY })],
        cityHistory: {
          version: 1,
          samples: [
            makeSample({
              paceYear: 1,
              population: Number.NaN,
              happiness: Number.NaN,
              netCashflow: Number.NaN,
              modalTransitPct: Number.NaN,
              modalActivePct: Number.NaN,
            }),
          ],
          markers: [],
          lastSampleTick: 12,
          lastSamplePaceYear: 1,
        },
      })
    );
    const numericFields = [
      nanReport.paceYear,
      nanReport.population,
      nanReport.populationDelta,
      nanReport.treasury,
      nanReport.netCashflow,
      nanReport.happiness,
      nanReport.happinessDelta,
      nanReport.transitSharePct,
      nanReport.activeSharePct,
      nanReport.busiestLineRiders,
    ];
    for (const val of numericFields) {
      expect(Number.isFinite(val)).toBe(true);
    }
    expect(JSON.stringify(nanReport)).not.toContain('NaN');
    expect(JSON.stringify(nanReport)).not.toContain('undefined');
  });

  it('supports an explicit civOpt override and escapes XSS payloads in rendered HTML', () => {
    const xssWorld = `A & B <img src=x onerror="alert('w')">`;
    const xssCiv = `<script>alert("civ")</script> & Co's`;
    const xssLine = `<svg onload=alert('line')>`;
    const xssDistrict = `<b>Harbor</b> & "Pier"`;
    const xssMarker = `<script>alert('m')</script>`;

    const primaryCiv = makeCiv({ id: 1, name: 'Safe City' });
    const targetCiv = makeCiv({
      id: 2,
      name: xssCiv,
      population: 900,
      gold: 500,
      neighborhoodReport: {
        civId: 2,
        avgBuildingAgeYears: 10,
        heritageScore: 50,
        historicLotCount: 2,
        blightPct: 0,
        affordabilityPct: 70,
        tourismHeritageMult: 1,
        laborStaffingMult: 1,
        districtReports: [
          makeDistrictReport({
            districtId: 7,
            districtName: xssDistrict,
            emergentTraits: [
              {
                id: 'port_district',
                label: `Port & "Dock"`,
                icon: '⚓',
                strength: 70,
                proSummary: 'p',
                conSummary: 'c',
              },
            ],
          }),
        ],
      },
    });

    const cityHistory: CityHistoryLog = {
      version: 1,
      samples: [
        makeSample({ tick: 12, paceYear: 1, population: 400, happiness: 70 }),
        makeSample({ tick: 24, paceYear: 2, population: 900, happiness: 80 }),
      ],
      markers: [{ tick: 24, paceYear: 2, label: xssMarker, category: 'milestone' }],
      lastSampleTick: 24,
      lastSamplePaceYear: 2,
    };

    const report = buildAnnualGazetteReport(
      makeWorld({
        worldName: xssWorld,
        paceYear: 2,
        civs: [primaryCiv, targetCiv],
        transitLines: [makeTransitLine({ id: 'x1', civId: 2, name: xssLine, riders: 210 })],
        cityHistory,
      }),
      targetCiv
    );

    expect(report.civName).toBe(xssCiv);
    const html = renderAnnualGazetteCardHtml(report);
    expect(html).toContain('<section class="annual-gazette-card" aria-label="Annual City Gazette">');
    expect(html).toContain('data-gazette-action="save-postcard"');
    expect(html).toContain('📸 Save Year Postcard');
    expect(html).toContain('class="gazette-head"');
    expect(html).toContain('class="gazette-headline"');
    expect(html).toContain('class="gazette-metrics"');
    expect(html).toContain('<ul class="gazette-highlights">');

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<svg onload');
    expect(html).not.toContain('<b>Harbor</b>');
    expect(html).toContain('&lt;script&gt;alert(&quot;civ&quot;)&lt;/script&gt; &amp; Co&#39;s');
    expect(html).toContain('&lt;svg onload=alert(&#39;line&#39;)&gt;');
    expect(html).toContain('&lt;b&gt;Harbor&lt;/b&gt; &amp; &quot;Pier&quot;');
    expect(html).toContain('&lt;script&gt;alert(&#39;m&#39;)&lt;/script&gt;');
  });
});
