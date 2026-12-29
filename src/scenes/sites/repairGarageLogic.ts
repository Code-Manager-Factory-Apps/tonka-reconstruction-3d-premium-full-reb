/**
 * Pure deterministic state machine for Job Site 1: Repair Garage.
 *
 * 4 broken machines (flat tyre, dead battery, empty fuel tank, loose bolts),
 * each requiring a 3- or 4-step tool sequence (including spark, ratchet,
 * and engine start). Win fires strictly when all 4 machines are running.
 */

export type RepairMachineId =
  | 'flat-tyre'
  | 'dead-battery'
  | 'empty-fuel'
  | 'loose-bolts';

export type RepairToolId =
  | 'jack-up'
  | 'ratchet'
  | 'air-pump'
  | 'spark'
  | 'charge'
  | 'fuel-fill'
  | 'prime'
  | 'torque'
  | 'engine-start';

export interface RepairMachineState {
  readonly id: RepairMachineId;
  readonly label: string;
  readonly faultLabel: string;
  readonly steps: readonly RepairToolId[];
  readonly currentStep: number;
  readonly running: boolean;
}

export interface RepairGarageState {
  readonly machines: readonly RepairMachineState[];
  readonly selectedMachineId: RepairMachineId | null;
  readonly repairedCount: number;
  readonly won: boolean;
  readonly lastHint: string;
}

export type RepairStepOutcome =
  | 'step-advanced'
  | 'machine-repaired'
  | 'site-won'
  | 'wrong-tool'
  | 'no-machine-selected'
  | 'already-running'
  | 'already-won';

export interface RepairStepResult {
  readonly state: RepairGarageState;
  readonly outcome: RepairStepOutcome;
  readonly machineId: RepairMachineId | null;
  readonly toolId: RepairToolId;
}

export const TOOL_LABELS: Readonly<Record<RepairToolId, string>> = {
  'jack-up': 'Floor Jack',
  ratchet: 'Ratchet Wrench',
  'air-pump': 'Air Pump',
  spark: 'Spark Tester',
  charge: 'Battery Charger',
  'fuel-fill': 'Fuel Nozzle',
  prime: 'Fuel Primer',
  torque: 'Torque Wrench',
  'engine-start': 'Start Engine',
};

const INITIAL_MACHINE_DEFS: readonly Omit<
  RepairMachineState,
  'currentStep' | 'running'
>[] = [
  {
    id: 'flat-tyre',
    label: 'Dump Truck',
    faultLabel: 'Flat Tyre',
    steps: ['jack-up', 'ratchet', 'air-pump', 'engine-start'],
  },
  {
    id: 'dead-battery',
    label: 'Bulldozer',
    faultLabel: 'Dead Battery',
    steps: ['spark', 'charge', 'engine-start'],
  },
  {
    id: 'empty-fuel',
    label: 'Excavator',
    faultLabel: 'Empty Fuel Tank',
    steps: ['fuel-fill', 'prime', 'engine-start'],
  },
  {
    id: 'loose-bolts',
    label: 'Road Roller',
    faultLabel: 'Loose Bolts',
    steps: ['ratchet', 'torque', 'spark', 'engine-start'],
  },
];

/** Create a fresh initial Repair Garage state with 0/4 machines running. */
export function createRepairGarageState(): RepairGarageState {
  return {
    machines: INITIAL_MACHINE_DEFS.map((def) => ({
      ...def,
      currentStep: 0,
      running: false,
    })),
    selectedMachineId: 'flat-tyre',
    repairedCount: 0,
    won: false,
    lastHint: 'Pick a machine bay and click the highlighted tool to fix it!',
  };
}

/** Reset the Repair Garage cleanly back to its initial state. */
export function resetRepairGarageState(): RepairGarageState {
  return createRepairGarageState();
}

/** Select a machine bay by ID. */
export function selectRepairMachine(
  state: RepairGarageState,
  machineId: RepairMachineId
): RepairGarageState {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return state;

  if (machine.running) {
    return {
      ...state,
      selectedMachineId: machineId,
      lastHint: `${machine.label} is already running! Pick another bay.`,
    };
  }

  const nextTool = machine.steps[machine.currentStep];
  return {
    ...state,
    selectedMachineId: machineId,
    lastHint: `${machine.label} (${machine.faultLabel}): use ${TOOL_LABELS[nextTool]} next.`,
  };
}

/** Return the expected next tool for the currently selected machine, or null. */
export function getExpectedTool(state: RepairGarageState): RepairToolId | null {
  if (!state.selectedMachineId) return null;
  const machine = state.machines.find((m) => m.id === state.selectedMachineId);
  if (!machine || machine.running) return null;
  return machine.steps[machine.currentStep] ?? null;
}

/** Apply a tool to the currently selected (or explicitly specified) machine. */
export function applyRepairTool(
  state: RepairGarageState,
  toolId: RepairToolId,
  explicitMachineId?: RepairMachineId
): RepairStepResult {
  if (state.won) {
    return {
      state,
      outcome: 'already-won',
      machineId: state.selectedMachineId,
      toolId,
    };
  }

  const targetId = explicitMachineId ?? state.selectedMachineId;
  if (!targetId) {
    return {
      state: {
        ...state,
        lastHint: 'Click a broken machine first!',
      },
      outcome: 'no-machine-selected',
      machineId: null,
      toolId,
    };
  }

  const machine = state.machines.find((m) => m.id === targetId);
  if (!machine) {
    return {
      state,
      outcome: 'no-machine-selected',
      machineId: null,
      toolId,
    };
  }

  if (machine.running) {
    return {
      state: {
        ...state,
        selectedMachineId: targetId,
        lastHint: `${machine.label} is already purring! Pick another machine.`,
      },
      outcome: 'already-running',
      machineId: targetId,
      toolId,
    };
  }

  const expectedTool = machine.steps[machine.currentStep];
  if (toolId !== expectedTool) {
    return {
      state: {
        ...state,
        selectedMachineId: targetId,
        lastHint: `Not quite! ${machine.label} needs ${TOOL_LABELS[expectedTool]}.`,
      },
      outcome: 'wrong-tool',
      machineId: targetId,
      toolId,
    };
  }

  const nextStep = machine.currentStep + 1;
  const nowRunning = nextStep >= machine.steps.length;

  const updatedMachines = state.machines.map((m) =>
    m.id === targetId
      ? {
          ...m,
          currentStep: nextStep,
          running: nowRunning,
        }
      : m
  );

  const repairedCount = updatedMachines.filter((m) => m.running).length;
  const won = repairedCount === updatedMachines.length;

  let nextSelected = targetId;
  let hint: string;
  let outcome: RepairStepOutcome;

  if (won) {
    outcome = 'site-won';
    hint = 'All 4 machines are running! Repair Garage complete!';
  } else if (nowRunning) {
    outcome = 'machine-repaired';
    const nextBroken = updatedMachines.find((m) => !m.running);
    if (nextBroken) {
      nextSelected = nextBroken.id;
      const nextTool = nextBroken.steps[nextBroken.currentStep];
      hint = `${machine.label} fixed! Next up: ${nextBroken.label} — use ${TOOL_LABELS[nextTool]}.`;
    } else {
      hint = `${machine.label} fixed!`;
    }
  } else {
    outcome = 'step-advanced';
    const nextTool = machine.steps[nextStep];
    hint = `Great! Now use ${TOOL_LABELS[nextTool]} on ${machine.label}.`;
  }

  return {
    state: {
      machines: updatedMachines,
      selectedMachineId: nextSelected,
      repairedCount,
      won,
      lastHint: hint,
    },
    outcome,
    machineId: targetId,
    toolId,
  };
}

/** Check strictly whether all 4 machines are running. */
export function isRepairGarageWon(state: RepairGarageState): boolean {
  return (
    state.machines.length === 4 &&
    state.machines.every((m) => m.running) &&
    state.repairedCount === 4 &&
    state.won
  );
}
