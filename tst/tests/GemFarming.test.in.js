import "src/lib/Triggers.js";
import "tst/stubs/observable.stub.js";
import "src/lib/Utils/Route.js";
import "src/lib/GemFarming.js";
import "src/lib/Instances/Gym.js";
const GymList = {};

// Focus only needs the selected task for these tests.
const AutomationFocusAchievements = {};
import "src/lib/Focus/Quests.js";
const AutomationFocusPokerusCure = {};
const AutomationFocusShadowPurification = { watchChamber: jest.fn() };
import "src/lib/Focus.js";

const farming = AutomationGemFarming;
const states = { idle: 0, town: 1, fighting: 2, gym: 3, dungeon: 4, battleFrontier: 5 };
const GameConstants = { GameState: states };
const player = { _town: observable(null), town: { name: "Home" }, route: 0, region: 0 };
const balances = [100, 100, 100].map(observable);
const game = {
    statistics: {
        secondsPlayed: observable(0), totalPokemonDefeated: observable(0),
        totalPokemonCaptured: observable(0), totalPokemonHatched: observable(0)
    },
    _gameState: observable(states.town),
    get gameState() { return this._gameState(); },
    set gameState(state) { this._gameState(state); },
    gems: { canAccess: () => true, gemWallet: balances },
    battleFrontier: { leave: jest.fn(() => game.gameState = states.town) }
};
const App = { game };
const Battle = { enemyPokemon: observable(null), catching: observable(false) };
const BattleFrontierRunner = { started: observable(false) };
const settings = new Map();
const route = AutomationUtilsRoute;
player.highestRegion = () => 0;
const Routes = { regionRoutes: [1, 2].map(number => ({ number, region: 0, isUnlocked: () => true })) };
const RouteHelper = { getAvailablePokemonList: number => [number] };
const PokemonFactory = { routeHealth: () => 1 };
const pokemonMap = { 1: { type: [0] }, 2: { type: [1] } };
GameConstants.Region = { alola: 6 };
route.moveToRoute = jest.fn();
route.moveToTown = jest.fn(name => player.town.name = name);
const gym = { Name: "Leader", Town: "Gym town", Rate: 1 };
const Automation = {
    GemFarming: farming,
    InitSteps: { BuildMenu: 0, Finalize: 1 },
    BattleItems: { featureKey: "BattleItems-Enabled" },
    Click: { Settings: {}, toggleAutoClick: jest.fn() },
    Hatchery: { Settings: {}, toggleAutoHatchery: jest.fn() },
    Underground: { Settings: {}, toggleAutoMining: jest.fn() },
    Farm: { Settings: {}, toggleAutoFarming: jest.fn() },
    Utils: {
        Route: route,
        Pokeball: { disableAutomationFilter: jest.fn() },
        isInstanceOf: (quest, type) => quest === type,
        isInInstanceState: () => [states.dungeon, states.battleFrontier].includes(game.gameState),
        Battle: {
            calculateClickAttack: () => 1,
            getPlayerWorstAttackPerSecondForAllRegions: () => new Map([[0, 1]]),
            getGameTickCountNeededToDefeatPokemon: () => 1
        },
        Gym: { findBestGymForFarmingType: type => type === 1 ? gym : null },
        LocalStorage: { setDefaultValue: jest.fn(), getValue: key => settings.get(key), setValue: (key, value) => settings.set(key, String(value)) }
    },
    Gym: { Settings: { FeatureEnabled: "gym" }, GymSelectElem: {}, startAutoFight: jest.fn() },
    Dungeon: { Settings: { FeatureEnabled: "dungeon" }, stopAfterThisRun: jest.fn() },
    BattleFrontier: { Settings: { FeatureEnabled: "frontier" }, ForceStop: jest.fn() },
    Menu: {
        AutomationButtonsDiv: { appendChild: jest.fn() },
        createTextInputElement: jest.fn(() => ({
            style: {}, classList: { toggle: jest.fn(), remove: jest.fn() }, setAttribute: jest.fn()
        })),
        createAnimatedCheckMarkElement: () => ({ style: {} }),
        showCheckmark: jest.fn(),
        forceAutomationState: jest.fn((key, value) => settings.set(key, String(value))),
        setButtonDisabledState: jest.fn()
    },
    Notifications: { sendWarningNotif: jest.fn() },
    Focus: AutomationFocus
};

jest.spyOn(Automation.Focus, "setPaused");
Automation.Focus.__internal__focusSelectElem = { value: "XP" };

beforeEach(() =>
{
    jest.useFakeTimers();
    jest.clearAllMocks();
    settings.clear();
    settings.set(farming.Settings.FeatureEnabled, "true");
    settings.set(farming.Settings.Lower, "100");
    settings.set(farming.Settings.Upper, "200");
    balances.forEach(balance => balance(100));
    player.town.name = "Home";
    game.gameState = states.town;
});

afterEach(() =>
{
    game.gameState = states.town;
    settings.set(farming.Settings.FeatureEnabled, "false");
    farming.initialize(Automation.InitSteps.Finalize);
    jest.advanceTimersByTime(50);
    expect(jest.getTimerCount()).toBe(0);
    for (const source of [...balances, game._gameState, Battle.enemyPokemon, Battle.catching,
                          BattleFrontierRunner.started, ...Object.values(game.statistics)])
    {
        expect(source.listenerCount()).toBe(0);
    }
    jest.useRealTimers();
});

test("reacts to balance changes and resumes interrupted refills up to the upper threshold", () =>
{
    farming.initialize(Automation.InitSteps.Finalize);
    expect(Automation.Focus.setPaused).not.toHaveBeenCalled();
    balances[0](99);
    balances[2](0); // No reachable source

    expect(route.moveToRoute).not.toHaveBeenCalled();
    jest.advanceTimersByTime(0);
    expect(route.moveToRoute).toHaveBeenCalledWith(1, 0);

    balances[0](150);
    balances[1](70);
    jest.advanceTimersByTime(10000);
    expect(Automation.Gym.startAutoFight).toHaveBeenCalledWith("Leader");
    balances[1](200);
    game.gameState = states.gym;
    jest.advanceTimersByTime(10000);
    expect(route.moveToRoute).toHaveBeenCalledTimes(1);
    game.gameState = states.town;
    jest.advanceTimersByTime(50);
    expect(route.moveToRoute).toHaveBeenCalledTimes(2);
    balances[0](200);
    jest.advanceTimersByTime(10000);
    expect(route.moveToTown).toHaveBeenLastCalledWith("Home");
    expect(Automation.Focus.setPaused).toHaveBeenLastCalledWith(false);
});

test("chooses the next gem at gym start and allows at most one extra fight", () =>
{
    const previousGym = Automation.Gym;
    Automation.Gym = AutomationGym;
    const id = AutomationGym.Settings.FeatureEnabled;
    AutomationGym.__internal__gymFightButton = { hidden: false };
    AutomationGym.GymSelectElem = { value: gym.Name, selectedIndex: 0 };
    player.town.name = gym.Town;
    const repeat = jest.fn(() =>
    {
        game.gameState = states.idle;
        AutomationGym.__internal__updateDivVisibilityAndContent();
        game.gameState = states.gym;
    });
    GymList[gym.Name] = { parent: player.town, protectedOnclick: repeat };
    settings.set(id, "true");
    game.gameState = states.gym;
    balances[1](10);
    balances[0](20);
    const forceState = Automation.Menu.forceAutomationState;
    Automation.Menu.forceAutomationState = jest.fn((key, enabled) =>
    {
        forceState(key, enabled);
        if (key === id) AutomationGym.__internal__toggleGymFight(enabled);
    });
    AutomationGym.__internal__toggleGymFight(true);
    try
    {
        farming.initialize(Automation.InitSteps.Finalize);
        // The first reward makes the route more attractive, then the gym takes priority again.
        balances[1](30);
        jest.advanceTimersByTime(0);
        expect(settings.get(id)).toBe("true");
        expect(farming.canRepeatGym()).toBe(true);
        balances[0](40);

        for (let fight = 1; fight <= 3; fight++)
        {
            game.gameState = states.town;
            jest.runAllTicks();
            expect(repeat).toHaveBeenCalledTimes(fight);
            expect(game.gameState).toBe(states.gym);
            jest.advanceTimersByTime(1);
        }
        expect(Automation.Menu.forceAutomationState).not.toHaveBeenCalledWith(id, false);

        // The reward is noticed at the next start. Only that fight may finish.
        balances[1](200);
        game.gameState = states.town;
        jest.advanceTimersByTime(50);
        expect(repeat).toHaveBeenCalledTimes(4);
        expect(farming.canRepeatGym()).toBe(false);
        expect(route.moveToRoute).not.toHaveBeenCalled();
        game.gameState = states.town;
        jest.advanceTimersByTime(50);
        expect(repeat).toHaveBeenCalledTimes(4);
        expect(route.moveToRoute).toHaveBeenCalledWith(1, 0);
        expect(settings.get(id)).toBe("false");
    }
    finally
    {
        AutomationGym.__internal__toggleGymFight(false);
        Automation.Gym = previousGym;
        Automation.Menu.forceAutomationState = forceState;
    }
});

test("waits for the route opponent to change and catching to finish", () =>
{
    game.gameState = states.fighting;
    Battle.enemyPokemon({});
    balances[0](10);
    farming.initialize(Automation.InitSteps.Finalize);
    jest.advanceTimersByTime(1000);
    expect(route.moveToRoute).not.toHaveBeenCalled();
    Battle.enemyPokemon({});
    Battle.catching(true);
    jest.advanceTimersByTime(50);
    expect(route.moveToRoute).not.toHaveBeenCalled();
    Battle.catching(false);
    jest.advanceTimersByTime(50);
    expect(route.moveToRoute).toHaveBeenCalledWith(1, 0);
});

test("waits for the dungeon and uses the latest priority", () =>
{
    game.gameState = states.dungeon;
    settings.set("dungeon", "true");
    balances[0](50);
    farming.initialize(Automation.InitSteps.Finalize);
    expect(route.canMoveToRegion(0)).toBe(false);
    expect(Automation.Dungeon.stopAfterThisRun).toHaveBeenCalled();
    balances[1](10);
    jest.advanceTimersByTime(10000);
    expect(route.moveToRoute).not.toHaveBeenCalled();
    expect(route.moveToTown).not.toHaveBeenCalled();
    game.gameState = states.town;
    jest.advanceTimersByTime(50);
    expect(Automation.Gym.startAutoFight).toHaveBeenCalledWith("Leader");
});

test("only leaves Battle Frontier after the run ends", () =>
{
    game.gameState = states.battleFrontier;
    BattleFrontierRunner.started(true);
    balances[0](0);
    farming.initialize(Automation.InitSteps.Finalize);
    jest.advanceTimersByTime(10000);
    expect(game.battleFrontier.leave).not.toHaveBeenCalled();
    BattleFrontierRunner.started(false);
    jest.advanceTimersByTime(50);
    expect(game.battleFrontier.leave).toHaveBeenCalledTimes(1);
    expect(route.moveToRoute).toHaveBeenCalledWith(1, 0);
});

test("turning off while waiting cancels the pending destination", () =>
{
    game.gameState = states.gym;
    balances[1](30);
    farming.initialize(Automation.InitSteps.Finalize);
    settings.set(farming.Settings.FeatureEnabled, "false");
    farming.initialize(Automation.InitSteps.Finalize);
    game.gameState = states.town;
    jest.advanceTimersByTime(20000);
    expect(route.moveToTown).not.toHaveBeenCalled();
    expect(Automation.Gym.startAutoFight).not.toHaveBeenCalled();
    expect(Automation.Focus.setPaused).toHaveBeenLastCalledWith(false);
});

test("a refill completed inside a dungeon no longer causes a detour", () =>
{
    game.gameState = states.dungeon;
    balances[0](25);
    farming.initialize(Automation.InitSteps.Finalize);
    balances[0](200);
    jest.advanceTimersByTime(10000);
    game.gameState = states.town;
    jest.advanceTimersByTime(50);
    expect(route.moveToRoute).not.toHaveBeenCalled();
    expect(Automation.Focus.setPaused).toHaveBeenLastCalledWith(false);
});

test("cancelling before a Frontier loss leaves the player in the lobby", () =>
{
    game.gameState = states.battleFrontier;
    BattleFrontierRunner.started(true);
    balances[0](0);
    farming.initialize(Automation.InitSteps.Finalize);
    settings.set(farming.Settings.FeatureEnabled, "false");
    farming.initialize(Automation.InitSteps.Finalize);
    expect(Automation.Focus.setPaused).toHaveBeenLastCalledWith(false);
    BattleFrontierRunner.started(false);
    jest.advanceTimersByTime(50);
    expect(game.battleFrontier.leave).not.toHaveBeenCalled();
    expect(route.moveToRoute).not.toHaveBeenCalled();
    expect(Automation.Focus.setPaused).toHaveBeenLastCalledWith(false);
});

test("a zero start threshold keeps farming idle even at zero gems", () =>
{
    settings.set(farming.Settings.Lower, "0");
    balances.forEach(balance => balance(0));
    farming.initialize(Automation.InitSteps.Finalize);
    jest.advanceTimersByTime(10000);
    expect(Automation.Focus.setPaused).not.toHaveBeenCalled();
});

test("Focus stays paused during refills and resumes once with its saved preference", () =>
{
    const task = { id: "XP", run: jest.fn(), refreshRateAsMs: 1000 };
    Automation.Focus.__internal__functionalities = [task];
    settings.set(Automation.Focus.Settings.FeatureEnabled, "true");
    Automation.Focus.initialize(Automation.InitSteps.Finalize);
    balances[0](50);
    farming.initialize(Automation.InitSteps.Finalize);

    // The disabled Focus button is a span and can still receive click events.
    Automation.Focus.__internal__toggleFocus();
    jest.advanceTimersByTime(9000);
    expect(task.run).toHaveBeenCalledTimes(1);

    balances[0](200);
    jest.advanceTimersByTime(1000);
    expect(task.run).toHaveBeenCalledTimes(2);
    expect(settings.get(Automation.Focus.Settings.FeatureEnabled)).toBe("true");
    Automation.Focus.__internal__toggleFocus(false);
});

test.each([false, true])("Gems menu follows Gem Box access (initially unlocked: %s)", unlocked =>
{
    const advanceUnlockCheck = () =>
    {
        game.statistics.secondsPlayed(game.statistics.secondsPlayed() + 5);
        jest.advanceTimersByTime(0);
    };
    const container = { hidden: false };
    const access = jest.spyOn(game.gems, "canAccess").mockReturnValue(unlocked);
    const build = jest.spyOn(farming, "__internal__buildMenu").mockImplementation(() => {});
    const toggle = jest.spyOn(farming, "__internal__toggleGemFarming");
    global.document = { createElement: () => container };
    try
    {
        farming.initialize(Automation.InitSteps.BuildMenu);
        farming.initialize(Automation.InitSteps.Finalize);
        expect(Automation.Menu.AutomationButtonsDiv.appendChild).toHaveBeenCalledWith(container);
        if (!unlocked)
        {
            advanceUnlockCheck();
            expect(container.hidden).toBe(true);
            expect(build).not.toHaveBeenCalled();
            expect(toggle).not.toHaveBeenCalled();

            access.mockReturnValue(true);
            advanceUnlockCheck();
        }

        advanceUnlockCheck();
        expect(container.hidden).toBe(false);
        expect(build).toHaveBeenCalledWith(container);
        expect(build).toHaveBeenCalledTimes(1);
        expect(toggle).toHaveBeenCalledTimes(1);
    }
    finally
    {
        delete global.document;
        access.mockRestore();
        build.mockRestore();
        toggle.mockRestore();
    }
});

function buildThresholdInput(key)
{
    const row = { style: {}, classList: { add() {} }, setAttribute() {}, appendChild() {} };
    global.document = { createElement: () => row };
    try
    {
        farming.__internal__addThreshold(row, "Threshold", key);
        return Automation.Menu.createTextInputElement.mock.results.at(-1).value;
    }
    finally
    {
        delete global.document;
    }
}

test("threshold inputs save after editing and reject invalid balances", () =>
{
    const input = buildThresholdInput(farming.Settings.Upper);
    expect(Automation.Menu.createTextInputElement).toHaveBeenCalledWith(-1, "[0-9]");
    expect(input.innerText).toBe("200");

    input.innerText = "300";
    input.oninput();
    jest.advanceTimersByTime(2000);
    input.innerText = "3000";
    input.oninput();
    jest.advanceTimersByTime(2000);
    expect(settings.get(farming.Settings.Upper)).toBe("200");
    jest.advanceTimersByTime(1000);
    input.onblur();
    expect(settings.get(farming.Settings.Upper)).toBe("3000");
    expect(Automation.Menu.showCheckmark).toHaveBeenCalledTimes(1);

    for (const invalid of ["", "100", "3e4", "1.5", "-1"])
    {
        input.innerText = invalid;
        input.oninput();
        expect(input.classList.toggle).toHaveBeenLastCalledWith("invalid", true);
        input.onblur();
        expect(input.innerText).toBe("3000");
    }
    expect(Automation.Menu.showCheckmark).toHaveBeenCalledTimes(1);
});

test("lowering the start threshold releases Quests before a Frontier loss", () =>
{
    game.gameState = states.battleFrontier;
    BattleFrontierRunner.started(true);
    let quest = "ClearBattleFrontierQuest";
    const task = {
        id: "Quests",
        run: () => AutomationFocusQuests.__internal__workOnQuest([quest]),
        refreshRateAsMs: 1000
    };
    Automation.Focus.__internal__functionalities = [task];
    Automation.Focus.__internal__focusSelectElem.value = task.id;
    settings.set(Automation.Focus.Settings.FeatureEnabled, "true");
    Automation.Focus.initialize(Automation.InitSteps.Finalize);
    farming.initialize(Automation.InitSteps.Finalize);

    try
    {
        const input = buildThresholdInput(farming.Settings.Lower);
        input.innerText = "150";
        input.oninput();
        jest.advanceTimersByTime(10000);
        expect(Automation.Focus.__internal__focusSelectElem.disabled).toBe(true);

        input.innerText = "50";
        input.oninput();
        input.onblur();
        expect(Automation.Focus.__internal__focusSelectElem.disabled).toBe(false);
        expect(game.battleFrontier.leave).not.toHaveBeenCalled();
        expect(Automation.BattleFrontier.ForceStop).not.toHaveBeenCalled();

        quest = "DefeatPokemonsQuest";
        game.statistics.secondsPlayed(game.statistics.secondsPlayed() + 1);
        jest.advanceTimersByTime(0);
        expect(Automation.BattleFrontier.ForceStop).toHaveBeenCalledTimes(1);
        expect(route.moveToRoute).not.toHaveBeenCalled();
    }
    finally
    {
        settings.set(Automation.Focus.Settings.FeatureEnabled, "false");
        Automation.Focus.__internal__toggleFocus(false);
        Automation.Focus.__internal__focusSelectElem.value = "XP";
    }
});

test("uses the opponent at reward time when a defeat replaces it in the same tick", () =>
{
    balances[0](20);
    farming.initialize(Automation.InitSteps.Finalize);
    game.gameState = states.fighting;
    Battle.enemyPokemon({});
    balances[0](200);
    Battle.enemyPokemon({});
    expect(route.moveToTown).not.toHaveBeenCalled();
    jest.advanceTimersByTime(0);
    expect(route.moveToTown).toHaveBeenCalledWith("Home");
});

test("reuses a search across rewards until priorities change or ten game seconds pass", () =>
{
    const search = jest.spyOn(route, "findBestGemLocation");
    balances[0](10);
    farming.initialize(Automation.InitSteps.Finalize);
    balances[0](20);
    jest.advanceTimersByTime(0);
    expect(search).toHaveBeenCalledTimes(1);
    game.statistics.secondsPlayed(game.statistics.secondsPlayed() + 10);
    jest.advanceTimersByTime(0);
    expect(search).toHaveBeenCalledTimes(2);
    balances[1](5);
    jest.advanceTimersByTime(0);
    expect(search).toHaveBeenLastCalledWith(1);
    search.mockRestore();
});

test("the last reward can cancel travel even if the town event arrives first", () =>
{
    game.gameState = states.dungeon;
    balances[0](20);
    farming.initialize(Automation.InitSteps.Finalize);
    game.gameState = states.town;
    balances[0](200);
    jest.advanceTimersByTime(0);
    expect(route.moveToRoute).not.toHaveBeenCalled();
    expect(Automation.Focus.setPaused).toHaveBeenLastCalledWith(false);
});

test.each(["MineItemsQuest", "HatchEggsQuest"])("claims and replaces a completed %s while Gems controls movement", type =>
{
    const completed = {
        constructor: { name: type }, isCompleted: jest.fn(() => false),
        claimed: jest.fn(() => false), inProgress: () => true
    };
    const replacement = {
        constructor: { name: "DefeatPokemonsQuest" }, isCompleted: () => false,
        inProgress: () => false, begin: jest.fn()
    };
    game.quests = {
        currentQuests: observable([completed]),
        questList: () => [completed, replacement],
        claimQuest: jest.fn(() => completed.claimed.mockReturnValue(true)),
        canStartNewQuest: () => completed.claimed() && !replacement.begin.mock.calls.length
    };
    settings.set("Focus-" + type + "-Enabled", "true");
    settings.set("Focus-DefeatPokemonsQuest-Enabled", "true");
    settings.set(Automation.Focus.Settings.FeatureEnabled, "true");
    Automation.Focus.__internal__functionalities = [];
    AutomationFocusQuests.__registerFunctionalities(Automation.Focus.__internal__functionalities);
    Automation.Focus.__internal__focusSelectElem.value = "Quests";
    const workOnQuest = jest.spyOn(AutomationFocusQuests, "__internal__workOnQuest").mockImplementation(() => {});
    try
    {
        Automation.Focus.initialize(Automation.InitSteps.Finalize);
        workOnQuest.mockClear();
        balances[0](50);
        farming.initialize(Automation.InitSteps.Finalize);
        completed.isCompleted.mockReturnValue(true);
        game.statistics.secondsPlayed(game.statistics.secondsPlayed() + 1);
        jest.advanceTimersByTime(1000);
        game.statistics.secondsPlayed(game.statistics.secondsPlayed() + 1);
        jest.advanceTimersByTime(1000);

        expect(game.quests.claimQuest).toHaveBeenCalledWith(0);
        expect(game.quests.claimQuest).toHaveBeenCalledTimes(1);
        expect(replacement.begin).toHaveBeenCalledTimes(1);
        expect(workOnQuest).not.toHaveBeenCalled();
        expect(Automation.Hatchery.toggleAutoHatchery).toHaveBeenLastCalledWith(true);
        expect(Automation.Underground.toggleAutoMining).toHaveBeenLastCalledWith(true);

        balances[0](200);
        jest.advanceTimersByTime(0);
        game.statistics.secondsPlayed(game.statistics.secondsPlayed() + 1);
        jest.advanceTimersByTime(1000);
        expect(workOnQuest).toHaveBeenCalled();
    }
    finally
    {
        settings.set(Automation.Focus.Settings.FeatureEnabled, "false");
        Automation.Focus.__internal__toggleFocus(false);
        Automation.Focus.__internal__focusSelectElem.value = "XP";
        workOnQuest.mockRestore();
        delete game.quests;
    }
});
