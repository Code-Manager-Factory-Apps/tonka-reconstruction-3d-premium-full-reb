import { describe, expect, it } from 'vitest';
import { applyRepairTool, createRepairGarageState, isRepairGarageWon, resetRepairGarageState, selectRepairMachine } from '../../src/scenes/sites/repairGarageLogic';
import { createRockQuarryState, crushBoulder, deliverDumpTruckLoad, isRockQuarryWon, loadDumpTruck, resetRockQuarryState, selectQuarryVehicle } from '../../src/scenes/sites/rockQuarryLogic';
import { advanceRoadSegment, createRoadBuilderState, isRoadBuilderWon, resetRoadBuilderState, selectRoadVehicle } from '../../src/scenes/sites/roadBuilderLogic';

describe('site completion invariants', () => {
  it('requires all four complete garage repair sequences and resets cleanly', () => {
    let state = createRepairGarageState();
    const first = applyRepairTool(state, 'jack-up');
    expect(first.outcome).toBe('step-advanced');
    expect(first.state.won).toBe(false);
    state = first.state;
    const plans = [
      ['flat-tyre', ['ratchet', 'air-pump', 'engine-start']],
      ['dead-battery', ['spark', 'charge', 'engine-start']],
      ['empty-fuel', ['fuel-fill', 'prime', 'engine-start']],
      ['loose-bolts', ['ratchet', 'torque', 'spark', 'engine-start']],
    ] as const;
    for (const [machine, tools] of plans) {
      state = selectRepairMachine(state, machine);
      for (const tool of tools) state = applyRepairTool(state, tool, machine).state;
    }
    expect(isRepairGarageWon(state)).toBe(true);
    expect(resetRepairGarageState().repairedCount).toBe(0);
  });

  it('requires 10 crushed boulders and three delivered loads for Quarry', () => {
    let state = createRockQuarryState();
    state = crushBoulder(state, state.boulders[0].id).state;
    expect(state.won).toBe(false);
    for (const boulder of state.boulders) state = crushBoulder(state, boulder.id).state;
    state = selectQuarryVehicle(state, 'dump-truck');
    for (let i = 0; i < 3; i++) {
      state = loadDumpTruck(state).state;
      state = deliverDumpTruckLoad(state).state;
      if (i < 2) expect(state.won).toBe(false);
    }
    expect(isRockQuarryWon(state)).toBe(true);
    expect(crushBoulder(state, state.boulders[0].id).outcome).toBe('already-won');
    expect(resetRockQuarryState().crushedCount).toBe(0);
  });

  it('requires three correct vehicle stages on all twelve road segments', () => {
    let state = createRoadBuilderState();
    expect(advanceRoadSegment(state, 'seg-0').state.won).toBe(false);
    for (let i = 0; i < 12; i++) {
      const id = `seg-${i}`;
      state = advanceRoadSegment(state, id, 'grader').state;
      state = advanceRoadSegment(state, id, 'paver').state;
      state = advanceRoadSegment(state, id, 'roller').state;
      if (i < 11) expect(state.won).toBe(false);
    }
    expect(isRoadBuilderWon(state)).toBe(true);
    expect(resetRoadBuilderState().finishedCount).toBe(0);
  });
});
