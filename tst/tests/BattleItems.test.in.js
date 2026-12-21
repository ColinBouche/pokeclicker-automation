import "src/lib/BattleItems.js";
import "src/lib/Triggers.js";
import "tst/stubs/observable.stub.js";

const AutomationFocusAchievements = {}, AutomationFocusQuests = {}, AutomationFocusPokerusCure = {}, AutomationFocusShadowPurification = {};
import "src/lib/Focus.js";
const auto = AutomationBattleItems;
const PokemonType = { Grass: 1, Dark: 2, Fire: 3 };
const GameConstants = {
    GameState: { fighting: 1, gym: 2, dungeon: 3, temporaryBattle: 4, battleFrontier: 5 },
    BATTLE_TICK: 1000, Currency: { money: 0 }, Pokerus: { Contagious: 2 }
};
const DungeonBattle = { counter: 0 };
const Battle = { counter: 0, enemyPokemon: observable(null), catching: observable(false) };
const DungeonRunner = { timeBonus: observable(1), fighting: observable(false), timeLeft: observable(20000) };
const GymBattle = { counter: 0, gym: { moneyReward: 0 } };
const GymRunner = { timeBonus: observable(1), running: observable(false), timeLeft: observable(20000) };
const TemporaryBattleRunner = { running: observable(false) };
const BattleFrontierRunner = { started: observable(false) };
const pokemonMap = {};
const settings = new Map();
const Automation = {
    BattleItems: auto,
    Click: { Settings: { ClickInterval: "interval" }, isFeatureActive: observable(false) },
    Utils: { LocalStorage: {
        getValue: key => settings.get(key),
        setValue: (key, value) => settings.set(key, String(value)),
        unsetValue: key => settings.delete(key)
    } }
};
const player = { itemList: {}, effectList: {} };
const ItemList = {};
const ItemHandler = { useItem: jest.fn(name =>
{
    player.itemList[name](player.itemList[name]() - 1);
    player.effectList[name](30);
    return true;
}) };
const FluteEffectRunner = {
    activeGemTypes: () => [],
    numActiveFlutes: () => auto.flutes.filter(name => player.effectList[name]()).length,
    getLowestGem: jest.fn(() => 100),
    removeEffect: name => { player.effectList[name](0); player.itemList[name](1); }
};
const game = {
    _gameState: observable(1), statistics: { secondsPlayed: observable(0) },
    challenges: { list: { disableBattleItems: { active: observable(false) } } },
    party: {
        calculatePokemonAttack: () => (player.effectList.xAttack() ? 150 : 100) * (player.effectList.Yellow_Flute() ? 1.1 : 1),
        calculateClickAttack: () => 10,
        getPokemon: () => ({ pokerus: 2 }), hasShadowPokemon: () => false
    },
    badgeCase: { maxLevel: () => 100 }, breeding: { eggList: [] },
    purifyChamber: { currentFlow: () => 0, flowNeeded: () => 1 }
};
const App = { game };
const enemy = { health: observable(140), isAlive: () => enemy.health() > 0, reward: { amount: 5, currency: 0 }, exp: 1, ep: 1 };
const used = () => ItemHandler.useItem.mock.calls.map(([name]) => name);

beforeEach(() =>
{
    jest.useFakeTimers();
    jest.clearAllMocks();
    settings.clear();
    game.breeding.eggList = [];
    Automation.Click.isFeatureActive(false);
    FluteEffectRunner.getLowestGem.mockImplementation(() => 100);
    auto.timedRun = null;
    auto.managed.clear();
    auto.enabled.clear();
    game.statistics.secondsPlayed(0);
    GymRunner.running(false);
    GymRunner.timeLeft(20000);
    GymRunner.timeBonus(1);
    game.gameState = 1;
    DungeonBattle.counter = 0;
    DungeonRunner.fighting(false);
    DungeonRunner.timeLeft(20000);
    DungeonRunner.timeBonus(1);
    game.party.caughtPokemon = [{ level: 100 }];
    game.challenges.list.disableBattleItems.active(false);
    Battle.enemyPokemon(enemy);
    Battle.catching(false);
    enemy.health(140);
    for (const name of [...auto.items, ...auto.flutes])
    {
        player.itemList[name] = observable(2);
        player.effectList[name] = observable(0);
        ItemList[name] = { gemTypes: [], multiplyBy: 1.5, getMultiplier: () => 1.1 };
    }
});
afterEach(() => { auto.watcher?.dispose(); jest.useRealTimers(); });

test("battle items take priority and a one-hit kill needs no attack flute", () =>
{
    auto.enabled = new Set(["Yellow_Flute", "xAttack", "Lucky_incense", "White_Flute"]);
    enemy.health(105);
    auto.update();
    auto.update();
    expect(used()).toEqual(["Lucky_incense", "xAttack", "White_Flute"]);
});

test("no spending for a one-hit fight, capped party, disabled clicks or finished eggs", () =>
{
    auto.enabled = new Set(["Lucky_egg", "xAttack", "xClick", "Red_Flute", "Black_Flute"]);
    enemy.health(80);
    auto.update();
    expect(used()).toEqual([]);
    game.party.caughtPokemon[0].level = 90;
    game.breeding.eggList = [() => ({ isNone: () => false, canHatch: () => false })];
    auto.update();
    expect(used()).toEqual(["Lucky_egg", "Red_Flute"]);
});

test.each(["challenge", "empty bag"])("%s allows an effective flute fallback", reason =>
{
    auto.enabled = new Set(["xAttack", "Yellow_Flute"]);
    enemy.health(105);
    if (reason === "challenge") game.challenges.list.disableBattleItems.active(true);
    else player.itemList.xAttack(0);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
});

test("catch rewards are enabled only during the catch and manual flutes survive leaving", () =>
{
    auto.enabled = new Set(["Blue_Flute", "Token_collector", "White_Flute"]);
    player.effectList.White_Flute(50);
    auto.update();
    expect(used()).toEqual([]);
    enemy.health(0);
    Battle.catching(true);
    auto.update();
    expect(used()).toEqual(["Token_collector", "Blue_Flute"]);
    game.gameState = 0;
    auto.update();
    expect(player.effectList.Blue_Flute()).toBe(0);
    expect(player.effectList.White_Flute()).toBe(50);
});

test("a new flute cannot exhaust an existing flute's gems", () =>
{
    auto.enabled.add("White_Flute");
    player.effectList.Red_Flute(2);
    FluteEffectRunner.getLowestGem.mockImplementation(name => name === "Red_Flute" ? 2 : 100);
    auto.update();
    expect(used()).toEqual([]);
});

test("saved settings start one watcher and disabling the last feature stops it", () =>
{
    settings.set(auto.featureKey, "true");
    settings.set("BattleItems-White_Flute", "true");
    auto.configure();
    jest.runAllTimers();
    expect(used()).toEqual(["White_Flute"]);
    auto.managed.clear();
    settings.set("BattleItems-White_Flute", "false");
    auto.configure();
    expect(player.effectList.White_Flute()).toBe(0);
    expect(Battle.enemyPokemon.listenerCount()).toBe(0);
});

test("fast clicks finish before a party attack, slow clicks can use X Attack", () =>
{
    auto.enabled.add("xAttack");
    Automation.Click.isFeatureActive(true);
    auto.update();
    expect(used()).toEqual([]);
    settings.set("interval", "500");
    auto.update();
    expect(used()).toEqual(["xAttack"]);
});

test("Time Flute follows estimated defeat time instead of a fixed ten-second threshold", () =>
{
    auto.enabled = new Set(["Time_Flute", "Dowsing_machine"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    DungeonRunner.timeLeft(9800);
    auto.update();
    expect(used()).toEqual(["Dowsing_machine"]);
    DungeonRunner.timeLeft(1900);
    auto.update();
    DungeonRunner.timeBonus(1.1);
    DungeonRunner.timeLeft(2090);
    enemy.health(40);
    auto.update();
    expect(used()).toEqual(["Dowsing_machine", "Time_Flute"]);
    expect(player.effectList.Time_Flute()).toBeGreaterThan(0);
    DungeonRunner.timeLeft(30000);
    auto.update();
    expect(player.effectList.Time_Flute()).toBe(0);
});

test("the master switch stops managed flutes and retains individual selections", () =>
{
    settings.set("BattleItems-White_Flute", "true");
    for (const enabled of [false, true, false, true])
    {
        settings.set(auto.featureKey, String(enabled));
        auto.configure();
        jest.runAllTimers();
        expect(Boolean(player.effectList.White_Flute())).toBe(enabled);
        expect(Battle.enemyPokemon.listenerCount()).toBe(Number(enabled));
    }
});

test.each([
    [100, ["Lucky_incense", "Time_Flute"]],
    [2, ["Lucky_incense", "Time_Flute"]],
    [0, ["Lucky_incense", "Black_Flute", "Yellow_Flute"]]
])("timed fights prioritize Time Flute before both attack flutes with %i time gems", (gems, expected) =>
{
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    Automation.Click.isFeatureActive(true);
    settings.set(auto.timePriorityKey, "true");
    // Both flutes together reach 330 damage by the first party tick.
    enemy.health(325);
    auto.enabled = new Set(["Black_Flute", "Yellow_Flute", "Time_Flute", "Lucky_incense"]);
    FluteEffectRunner.getLowestGem.mockImplementation(name => name === "Time_Flute" ? gems : 100);
    auto.update();
    expect(used()).toEqual(expected);
});

test("Focus follows the Battle Items master switch and estimates without consuming anything", () =>
{
    auto.enabled = new Set(["xAttack", "xClick", "Yellow_Flute", "Black_Flute", "Red_Flute"]);
    ItemList.Yellow_Flute.gemTypes = ["Grass"];
    ItemList.Black_Flute.gemTypes = ["Dark"];
    ItemList.Red_Flute.gemTypes = ["Fire"];
    expect(AutomationFocus.farmingAttackBonuses()).toBeNull();
    settings.set(auto.featureKey, "true");
    const bonuses = AutomationFocus.farmingAttackBonuses();
    expect(bonuses.clickAttack).toBeCloseTo(1.65);
    expect(bonuses.pokemonAttack).toBeCloseTo(1.65);
    expect(bonuses.gemTypes).toEqual(new Set([1, 2, 3]));
    settings.set(auto.featureKey, "false");
    expect(AutomationFocus.farmingAttackBonuses()).toBeNull();
    expect(used()).toEqual([]);
});

test("projected damage excludes live, unavailable, unselected and challenge-blocked bonuses", () =>
{
    auto.enabled = new Set(["xAttack", "xClick", "Black_Flute", "Yellow_Flute"]);
    player.effectList.xClick(10);
    player.itemList.xAttack(0);
    player.effectList.Black_Flute(30);
    ItemList.Red_Flute.gemTypes = ["Fire"];
    FluteEffectRunner.getLowestGem.mockImplementation(() => 2);
    const base = { clickAttack: 1, pokemonAttack: 1, gemTypes: new Set() };
    expect(auto.projectedAttackBonuses()).toEqual(base);
    player.itemList.xAttack(3);
    game.challenges.list.disableBattleItems.active(true);
    expect(auto.projectedAttackBonuses()).toEqual(base);
});

test.each([
    [9000000, 0, ["xClick"]],
    [9100000, 0, ["xClick", "Black_Flute"]],
    [9000000, 900, []]
])("Galar clicks against %i HP with %i ms elapsed on the party timer", (hp, elapsed, expected) =>
{
    Automation.Click.isFeatureActive(true);
    auto.enabled = new Set(["xAttack", "xClick", "Yellow_Flute", "Black_Flute"]);
    enemy.health(hp);
    Battle.counter = elapsed;
    jest.spyOn(game.party, "calculatePokemonAttack").mockReturnValue(16000000);
    jest.spyOn(game.party, "calculateClickAttack").mockImplementation(() =>
        (player.effectList.xClick() ? 2250000 : 1500000) * (player.effectList.Black_Flute() ? 1.1 : 1));
    try
    {
        auto.update();
        auto.update();
        expect(used()).toEqual(expected);
        expect(Boolean(player.effectList.Black_Flute())).toBe(expected.includes("Black_Flute"));
    }
    finally
    {
        jest.restoreAllMocks();
        Battle.counter = 0;
    }
});

test("refreshing attack estimates reruns token farming immediately unless movement is paused", () =>
{
    const run = jest.fn();
    Automation.Utils.isInInstanceState = () => false;
    AutomationFocus.__internal__activeFocus = { id: "DungeonTokens", run };
    AutomationFocus.__internal__refreshFarmingLocation();
    expect(run).toHaveBeenCalledTimes(1);
    AutomationFocus.__paused = true;
    AutomationFocus.__internal__refreshFarmingLocation();
    expect(run).toHaveBeenCalledTimes(1);
    AutomationFocus.__paused = false;
    AutomationFocus.__internal__activeFocus = null;
});

test.each([
    [900, 150, 163, ["xAttack", "Yellow_Flute"]],
    [900, 150, 145, ["xAttack"]],
    [900, 50, 160, ["xAttack"]],
    [0, 50, 163, ["xClick"]],
    [0, 50, 160, ["xClick", "Black_Flute"]]
])("dungeon boosts minimize defeat time at %i ms elapsed, %i ms clicks and %i HP", (elapsed, interval, hp, expected) =>
{
    auto.enabled = new Set(["xAttack", "xClick", "Black_Flute", "Yellow_Flute", "Time_Flute"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    DungeonBattle.counter = elapsed;
    settings.set("interval", String(interval));
    Automation.Click.isFeatureActive(true);
    enemy.health(hp);
    auto.update();
    expect(used()).toEqual(expected);
});

test("a dungeon one-shot keeps Yellow Flute and drops an unnecessary managed Black Flute", () =>
{
    auto.enabled = new Set(["xAttack", "xClick", "Black_Flute", "Yellow_Flute", "Time_Flute"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    DungeonBattle.counter = 900;
    Automation.Click.isFeatureActive(true);
    enemy.health(1620000);
    auto.managed.add("Black_Flute");
    player.effectList.Black_Flute(60);
    jest.spyOn(game.party, "calculatePokemonAttack").mockImplementation(() =>
        (player.effectList.xAttack() ? 1500000 : 1000000) * (player.effectList.Yellow_Flute() ? 1.1 : 1));
    jest.spyOn(game.party, "calculateClickAttack").mockImplementation(() =>
        player.effectList.Black_Flute() ? 33000 : 30000);
    try
    {
        auto.update();
        auto.update();
        expect(used()).toEqual(["xAttack", "Yellow_Flute"]);
        expect(player.effectList.Black_Flute()).toBe(0);
        expect(player.effectList.Yellow_Flute()).toBeGreaterThan(0);
    }
    finally
    {
        jest.restoreAllMocks();
    }
});

test.each(["gym", "dungeon"])("%s damage flutes stay stable through health changes and short gaps", state =>
{
    auto.enabled = new Set(["Time_Flute", "Yellow_Flute"]);
    game.gameState = GameConstants.GameState[state];
    GymRunner.running(state === "gym");
    DungeonRunner.fighting(state === "dungeon");
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
    enemy.health(10);
    game.statistics.secondsPlayed(3);
    auto.update();
    expect(player.effectList.Yellow_Flute()).toBeGreaterThan(0);
    Battle.enemyPokemon(null);
    auto.update();
    expect(player.effectList.Yellow_Flute()).toBeGreaterThan(0);
    Battle.enemyPokemon({ ...enemy });
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
    game.gameState = 0;
    auto.update();
    expect(player.effectList.Yellow_Flute()).toBe(0);
});

test("Time priority falls back to damage when the extended timer is too short", () =>
{
    settings.set(auto.timePriorityKey, "true");
    auto.enabled = new Set(["Time_Flute", "Yellow_Flute"]);
    game.gameState = GameConstants.GameState.gym;
    GymRunner.running(true);
    GymRunner.timeLeft(1500);
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
});

test("Time priority never overrides an unselected Time Flute", () =>
{
    settings.set(auto.timePriorityKey, "true");
    auto.enabled = new Set(["Yellow_Flute"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
});

test.each([
    [false, ["Yellow_Flute", "Time_Flute"]],
    [true, ["Time_Flute", "Yellow_Flute"]]
])("when both boosts are necessary activation honors time priority %s", (priority, expected) =>
{
    settings.set(auto.timePriorityKey, String(priority));
    auto.enabled = new Set(["Time_Flute", "Yellow_Flute"]);
    game.gameState = GameConstants.GameState.gym;
    GymRunner.running(true);
    GymRunner.timeLeft(950);
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(expected);
});

test("Time priority replaces managed damage flutes across consecutive dungeon fights", () =>
{
    settings.set(auto.timePriorityKey, "true");
    auto.enabled = new Set(["Time_Flute", "Yellow_Flute"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    DungeonRunner.timeLeft(1500);
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
    DungeonRunner.timeLeft(1400);
    DungeonBattle.counter = 600;
    Battle.enemyPokemon({ ...enemy });
    auto.update();
    expect(used()).toEqual(["Yellow_Flute", "Time_Flute"]);
    expect(player.effectList.Yellow_Flute()).toBe(0);
});
