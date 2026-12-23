import "src/lib/Triggers.js";
import "tst/stubs/observable.stub.js";
import "src/lib/Focus/ShadowPurification.js";

const focus = AutomationFocusShadowPurification;
const GameConstants = { ShadowStatus: { None: 0, Shadow: 1, Purified: 2 } };
const { None, Shadow, Purified } = GameConstants.ShadowStatus;
const party = { caughtPokemon: [] };
const chamber = {
    currentFlow: observable(0),
    flowNeeded: observable(100),
    selectedPokemon: observable(null),
    purify()
    {
        if (this.currentFlow() < this.flowNeeded() || this.selectedPokemon()?.shadow !== Shadow) return;
        this.selectedPokemon().shadow = Purified;
        this.currentFlow(0);
    }
};
const App = { game: { party, purifyChamber: chamber, statistics: {
    secondsPlayed: observable(0), totalPokemonDefeated: observable(0),
    totalPokemonCaptured: observable(0), totalPokemonHatched: observable(0)
} } };
const Automation = {
    Menu: { setButtonDisabledState: jest.fn() },
    Click: { Settings: {}, toggleAutoClick: jest.fn() },
    Utils: { isInInstanceState: () => true, Pokeball: { disableAutomationFilter: jest.fn() } },
    Focus: { __ensureNoInstanceIsInProgress: jest.fn() }
};

beforeEach(() => {
    jest.useFakeTimers();
    chamber.currentFlow(99);
    party.caughtPokemon = [{ shadow: None }, { shadow: Shadow }, { shadow: Shadow }];
    chamber.selectedPokemon(party.caughtPokemon[2]);
});

afterEach(() => {
    focus.__internal__stop();
    jest.useRealTimers();
});

test("purifies during a dungeon as soon as flow reaches 100%", () => {
    focus.__internal__start();
    jest.runOnlyPendingTimers();
    expect(chamber.selectedPokemon().shadow).toBe(Shadow);
    chamber.currentFlow(100);
    jest.runOnlyPendingTimers();
    expect(party.caughtPokemon[2].shadow).toBe(Purified);
});

test("purifies when starting with full flow", () => {
    chamber.currentFlow(100);
    focus.__internal__start();
    jest.runOnlyPendingTimers();
    expect(party.caughtPokemon[2].shadow).toBe(Purified);
});

test("selects the first available shadow only at full flow and advances after purification", () => {
    chamber.selectedPokemon(null);
    focus.__internal__start();
    jest.runOnlyPendingTimers();
    expect(chamber.selectedPokemon()).toBeNull();

    chamber.currentFlow(100);
    jest.runOnlyPendingTimers();
    expect(party.caughtPokemon[1].shadow).toBe(Purified);
    expect(party.caughtPokemon[2].shadow).toBe(Shadow);

    chamber.currentFlow(100);
    jest.runOnlyPendingTimers();
    expect(party.caughtPokemon[2].shadow).toBe(Purified);
});

test("keeps full flow until a shadow is caught", () => {
    chamber.selectedPokemon(undefined);
    party.caughtPokemon = [];
    chamber.currentFlow(100);
    focus.__internal__start();
    jest.runOnlyPendingTimers();
    expect(chamber.currentFlow()).toBe(100);

    party.caughtPokemon.push({ shadow: Shadow });
    App.game.statistics.totalPokemonCaptured(1);
    jest.runOnlyPendingTimers();
    expect(party.caughtPokemon[0].shadow).toBe(Purified);
});

test("stopping cancels pending purification and removes listeners", () => {
    focus.__internal__start();
    chamber.currentFlow(100);
    focus.__internal__stop();
    jest.runOnlyPendingTimers();
    expect(chamber.selectedPokemon().shadow).toBe(Shadow);
    expect(chamber.currentFlow.listenerCount()).toBe(0);
});
