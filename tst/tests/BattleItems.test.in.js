import "src/lib/BattleItems.js";
import "src/lib/Utils/RunEstimate.js";
import "src/lib/Instances/Dungeon.js";
import "src/lib/Triggers.js";
import "tst/stubs/observable.stub.js";

const AutomationFocusAchievements = {}, AutomationFocusQuests = {}, AutomationFocusPokerusCure = {}, AutomationFocusShadowPurification = {};
import "src/lib/Focus.js";
const auto = AutomationBattleItems;
const PokemonType = { Grass: 1, Dark: 2, Fire: 3 };
const GameConstants = {
    GameState: { fighting: 1, gym: 2, dungeon: 3, temporaryBattle: 4, battleFrontier: 5 },
    DungeonTileType: { enemy: 1, chest: 2, boss: 3, ladder: 4, entrance: 5, empty: 6 },
    GYM_TIME: 20000, DUNGEON_TIME: 20000, DUNGEON_TICK: 100, DUNGEON_LADDER_BONUS: 10000,
    Pokeball: { None: -1 }, ShadowStatus: { Shadow: 1 },
    BATTLE_TICK: 1000, Currency: { money: 0 }, Pokerus: { Contagious: 2 }
};
const DungeonBattle = { counter: 0, trainer: observable(null), trainerPokemonIndex: observable(0) };
const EncounterType = { dungeon: 1, dungeonBoss: 2, trainer: 3, mimic: 4 };
const PokemonHelper = { getPokemonByName: name => ({ id: name, type1: name }) };
const Battle = { counter: 0, enemyPokemon: observable(null), catching: observable(false) };
const DungeonRunner = { timeBonus: observable(1), fighting: observable(false), timeLeft: observable(20000) };
const GymBattle = { counter: 0, index: observable(0), gym: { moneyReward: 0, getPokemonList: () => [] } };
const GymRunner = { timeBonus: observable(1), running: observable(false), timeLeft: observable(20000) };
const TemporaryBattleRunner = { running: observable(false) };
const BattleFrontierRunner = { started: observable(false) };
const pokemonMap = {};
const settings = new Map();
const Automation = {
    BattleItems: auto, Dungeon: AutomationDungeon,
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
    _gameState: observable(1), statistics: { secondsPlayed: observable(0), totalPokemonDefeated: observable(0) },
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
const enemy = { maxHealth: observable(140), health: observable(140), isAlive: () => enemy.health() > 0, reward: { amount: 5, currency: 0 }, exp: 1, ep: 1 };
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
    auto.dungeonProgress = null;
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
    enemy.maxHealth(140);
    for (const name of [...auto.items, ...auto.flutes])
    {
        player.itemList[name] = observable(2);
        player.effectList[name] = observable(0);
        ItemList[name] = { gemTypes: [], multiplyBy: 1.5, getMultiplier: () => 1.1 };
    }
});
afterEach(() => { auto.watcher?.dispose(); auto.enemySubscription?.dispose(); jest.useRealTimers(); });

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

test("Time Flute releases when pace recovers against the unboosted countdown", () =>
{
    auto.enabled = new Set(["Time_Flute", "Dowsing_machine"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    DungeonRunner.timeLeft(9800);
    auto.update();
    expect(used()).toEqual(["Dowsing_machine"]);
    enemy.health(28);
    DungeonRunner.timeLeft(1900);
    auto.update();
    DungeonRunner.timeBonus(1.1);
    DungeonRunner.timeLeft(2090);
    enemy.health(27);
    auto.update();
    expect(used()).toEqual(["Dowsing_machine", "Time_Flute"]);
    expect(player.effectList.Time_Flute()).toBeGreaterThan(0);
    enemy.health(10);
    DungeonRunner.timeLeft(1980);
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
    enemy.maxHealth(635);
    enemy.health(635);
    auto.trackDungeonDamage(enemy);
    enemy.health(325);
    DungeonRunner.timeLeft(10000);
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

test("Time priority does not activate Time Flute before the first hit", () =>
{
    settings.set(auto.timePriorityKey, "true");
    auto.enabled = new Set(["Time_Flute", "Yellow_Flute"]);
    game.gameState = GameConstants.GameState.gym;
    GymRunner.running(true);
    GymRunner.timeLeft(1500);
    enemy.maxHealth(105);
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
    enemy.maxHealth(140);
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(expected);
});

test("Time priority replaces damage flutes only once the measured pace falls behind", () =>
{
    settings.set(auto.timePriorityKey, "true");
    auto.enabled = new Set(["Time_Flute", "Yellow_Flute"]);
    game.gameState = GameConstants.GameState.dungeon;
    DungeonRunner.fighting(true);
    enemy.maxHealth(211);
    enemy.health(211);
    auto.trackDungeonDamage(enemy);
    DungeonRunner.timeLeft(10000);
    enemy.health(105);
    auto.update();
    expect(used()).toEqual(["Yellow_Flute"]);
    DungeonRunner.timeLeft(9800);
    DungeonBattle.counter = 600;
    auto.update();
    expect(used()).toEqual(["Yellow_Flute", "Time_Flute"]);
    expect(player.effectList.Yellow_Flute()).toBe(0);
});

describe("remaining run estimates", () =>
{
    const type = GameConstants.DungeonTileType;
    const member = (name, maxHealth, shadow = 0) => ({
        name, maxHealth, shadow, getBaseData: () => PokemonHelper.getPokemonByName(name)
    });
    const tile = (kind, visited = false, tier = "common") => ({
        type: () => kind, isVisited: visited, isVisible: visited, metadata: { tier }
    });
    const flash = { apply: board => board[0].flat().forEach(t => t.isVisible = true) };
    const estimate = () => new AutomationRunEstimate(DungeonRunner, enemy).requiredTime(1000, 0, 1, 50);
    let floor;
    beforeEach(() =>
    {
        settings.set(auto.timePriorityKey, "true");
        settings.set(AutomationDungeon.Settings.SelectedChestMinRarity, "0");
        auto.enabled = new Set(["Yellow_Flute", "Time_Flute"]);
        game.gameState = GameConstants.GameState.dungeon;
        DungeonRunner.fighting(true);
        DungeonRunner.fightingBoss = observable(false);
        DungeonRunner.defeatedBoss = observable(null);
        DungeonRunner.chestsOpened = observable(0);
        DungeonRunner.dungeon = {
            baseHealth: 100, mimicList: [],
            availableMinions: () => ["Wild"], weightList: [1],
            availableBosses: () => [{ name: "Boss", baseHealth: 105 }], bossWeightList: [1]
        };
        floor = [[tile(type.boss), tile(type.enemy)], [tile(type.entrance, true), tile(type.enemy, true)]];
        DungeonRunner.map = { board: () => [floor], playerPosition: () => ({ floor: 0, x: 1, y: 1 }), flash };
        game.pokeballs = {
            calculatePokeballToUse: jest.fn(() => -1),
            calculateCatchTime: ball => [500, 1000][ball],
            pokeballs: [{ quantity: () => 10 }, { quantity: () => 10 }]
        };
        enemy.health(50);
    });
    afterEach(() =>
    {
        DungeonRunner.map = null;
        DungeonBattle.trainer(null);
        DungeonBattle.trainerPokemonIndex(0);
        AutomationDungeon.AutomationRequestedModes = [];
        GymBattle.index(0);
        GymBattle.gym.getPokemonList = () => [];
    });

    test.each([[11000, "Yellow_Flute"], [9800, "Time_Flute"]])("gym plans past the current one-hit opponent at %i ms", (time, flute) =>
    {
        game.gameState = GameConstants.GameState.gym;
        GymRunner.running(true);
        GymRunner.timeLeft(time);
        GymBattle.index(1);
        GymBattle.gym.getPokemonList = () => [member("Done", 65), member("Now", 140), member("Last", 105)];
        auto.update();
        expect(used()).toEqual([flute]);
    });

    test("the current fight is counted once, with forced encounters and boss overrides", () =>
    {
        expect(estimate()).toBe(4300);
        settings.set(AutomationDungeon.Settings.AvoidEncounters, "true");
        expect(estimate()).toBe(3100);
        settings.set(AutomationDungeon.Settings.SkipBoss, "true");
        expect(estimate()).toBe(1100);
        AutomationDungeon.AutomationRequestedModes = [AutomationDungeon.InternalModes.ForcePokemonFight];
        expect(estimate()).toBe(4300);
        expect(floor[0].every(t => !t.isVisible && !t.isVisited)).toBe(true);
    });

    test("predicted catches do not activate Time Flute when actual damage is on pace", () =>
    {
        DungeonRunner.timeLeft(16000);
        auto.update();
        expect(used()).toEqual(["Yellow_Flute"]);
        game.pokeballs.calculatePokeballToUse.mockReturnValue(0);
        settings.set(AutomationDungeon.Settings.BossCatchPokeballToUse, "1");
        // Active Yellow Flute reduces the estimated boss fight by one tick.
        expect(estimate()).toBe(5300);
        auto.update();
        expect(used()).toEqual(["Yellow_Flute"]);
    });

    test("selected chests require a move and scale boss HP, even without extra fights", () =>
    {
        DungeonRunner.dungeon.availableBosses = () => [{ name: "Boss", baseHealth: 100 }];
        floor[0][1] = tile(type.chest);
        expect(estimate()).toBe(3200);
        settings.set(AutomationDungeon.Settings.SelectedChestMinRarity, "2");
        expect(estimate()).toBe(2100);
        AutomationDungeon.AutomationRequestedModes = [AutomationDungeon.InternalModes.ForceChestOpening];
        expect(estimate()).toBe(3200);
    });

    test("remaining boss trainer team only pays catch time for shadow opponents", () =>
    {
        DungeonRunner.fightingBoss(true);
        DungeonBattle.trainerPokemonIndex(1);
        DungeonBattle.trainer({ getTeam: () => [member("Done", 900), member("Now", 900), member("Shadow", 105, 1)] });
        game.pokeballs.calculatePokeballToUse.mockReturnValue(0);
        expect(estimate()).toBe(3500);
        expect(game.pokeballs.calculatePokeballToUse).toHaveBeenCalledTimes(1);
    });

    test("a late first fight starts a fresh pace sample, then seconds and defeats both reassess Time Flute", () =>
    {
        DungeonRunner.fighting(false);
        Battle.enemyPokemon(null);
        settings.set(auto.featureKey, "true");
        settings.set("BattleItems-Time_Flute", "true");
        auto.configure();
        jest.runAllTimers();

        DungeonRunner.timeLeft(10000);
        enemy.health(140);
        Battle.enemyPokemon(enemy);
        DungeonRunner.fighting(true);
        jest.runAllTimers();
        enemy.health(50);
        DungeonRunner.timeLeft(9000);
        game.statistics.secondsPlayed(11);
        jest.runAllTimers();
        expect(used()).toEqual([]);

        // The opening walk still reduced the time available to finish.
        DungeonRunner.timeLeft(7000);
        game.statistics.secondsPlayed(13);
        jest.runAllTimers();
        expect(used()).toEqual(["Time_Flute"]);

        // No clock tick or enemy replacement needed to release during a gap.
        DungeonRunner.timeBonus(1.1);
        DungeonRunner.timeLeft(7700);
        enemy.health(0);
        game.statistics.totalPokemonDefeated(1);
        jest.runAllTimers();
        expect(auto.dungeonProgress.completed).toBe(140);
        expect(player.effectList.Time_Flute()).toBe(0);
    });

    test("a catch affects pace only as the dungeon clock actually counts down", () =>
    {
        enemy.health(140);
        auto.update();
        enemy.health(50);
        DungeonRunner.timeLeft(15000);
        auto.update();
        DungeonRunner.fighting(false);
        Battle.catching(true);
        enemy.health(0);
        DungeonRunner.timeLeft(12000);
        auto.update();
        expect(used()).not.toContain("Time_Flute");
        DungeonRunner.timeLeft(11500);
        auto.update();
        expect(used()).toContain("Time_Flute");
        expect(auto.dungeonProgress.completed).toBe(140);
    });

    test("opponents defeated before the deferred update are counted once, including overkill", () =>
    {
        settings.set(auto.featureKey, "true");
        settings.set("BattleItems-Time_Flute", "true");
        auto.configure();
        jest.runAllTimers();
        enemy.health(0);
        const second = { ...enemy, health: observable(100), maxHealth: observable(100), isAlive: () => second.health() > 0 };
        Battle.enemyPokemon(second);
        second.health(0);
        Battle.enemyPokemon(null);
        DungeonRunner.fighting(false);
        jest.runAllTimers();
        expect(auto.dungeonProgress.completed).toBe(240);
        auto.update();
        expect(auto.dungeonProgress.completed).toBe(240);
        settings.set(auto.featureKey, "false");
        auto.configure();
        expect(Battle.enemyPokemon.listenerCount()).toBe(0);
    });

    test("enabling mid-run starts a new sample and changing floors preserves it", () =>
    {
        DungeonRunner.encountersWon = () => 3;
        DungeonRunner.timeLeft(3000);
        auto.update();
        expect(used()).not.toContain("Time_Flute");
        enemy.health(0);
        DungeonRunner.fighting(false);
        DungeonRunner.map.playerPosition = () => ({ floor: 1 });
        DungeonRunner.timeLeft(12000);
        auto.update();
        const sample = auto.dungeonProgress;
        expect(sample.completed - sample.initialDamage).toBe(50);
        expect(sample.elapsed - sample.start).toBe(1000);
        DungeonRunner.map = { ...DungeonRunner.map };
        auto.update();
        expect(auto.dungeonProgress.completed).toBe(0);
        delete DungeonRunner.encountersWon;
    });

    test("an estimated slow catch cannot trigger Time Flute in advance", () =>
    {
        DungeonRunner.timeLeft(17000);
        game.pokeballs.calculatePokeballToUse.mockReturnValue(0);
        game.pokeballs.calculateCatchTime = () => 10000;
        auto.update();
        expect(used()).not.toContain("Time_Flute");
    });

    test("without Flash, avoiding fights still includes an enemy before the exit", () =>
    {
        settings.set(AutomationDungeon.Settings.AvoidEncounters, "true");
        DungeonRunner.map.flash = null;
        expect(estimate()).toBe(4300);
    });

    test("minion weights include the full trainer team and only catchable targets", () =>
    {
        const trainer = { getTeam: () => [member("First", 1), member("Second", 1)] };
        DungeonRunner.dungeon.availableMinions = () => ["Wild", trainer];
        DungeonRunner.dungeon.weightList = [1, 3];
        game.pokeballs.calculatePokeballToUse.mockImplementation(id => id === "Wild" ? 0 : -1);
        // Current fight + movement + 25% of a wild fight and catch + 75% of a team + boss.
        expect(estimate()).toBe(1000 + 300 + 0.25 * 1500 + 0.75 * 2000 + 2000);
    });

    test("the ladder bonus cannot rescue a floor that times out before reaching it", () =>
    {
        floor[0][0] = tile(type.ladder);
        const second = [[tile(type.boss), tile(type.enemy)], [tile(type.entrance, true), tile(type.empty)]];
        DungeonRunner.map.board = () => [floor, second];
        expect(estimate()).toBe(2300);
        DungeonRunner.dungeon.availableBosses = () => [{ name: "Boss", baseHealth: 1500 }];
        expect(estimate()).toBeGreaterThan(8000);
    });
});
