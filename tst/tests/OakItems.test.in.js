import "tst/imports/Pokeclicker.import.js";
import "tst/stubs/localStorage.stub.js";
import "tst/imports/AutomationUtils.import.js";

import "src/lib/Underground.js";

const document = { querySelector: () => null };
const UndergroundToolType = { Hammer: 0, Chisel: 1, Bomb: 2 };
const quests = [];
const Automation = { Underground: AutomationUnderground, Utils: AutomationUtils, Focus: { Quests: { oakQuests: () => quests } } };
const EncounterType = { trainer: 1, dungeon: 2 };
const GymRunner = { running: () => true };
const DungeonRunner = { fighting: () => true };
const TemporaryBattleRunner = { running: () => true };
const BattleFrontierRunner = { started: () => true };
const Battle = {};
const enemy = {
    maxHealth: () => 180, isAlive: () => true, catchRate: 50, exp: 10,
    reward: { currency: GameConstants.Currency.money, amount: 10 }
};
const growing = { isEmpty: () => false, stage: () => PlotStage.Sprout, mulchTimeLeft: 30 };
const manager = Automation.Utils.OakItem;
const storage = Automation.Utils.LocalStorage;
const oak = App.game.oakItems;
const active = () => oak.itemList.filter(item => item.isActive).map(item => item.name);

beforeEach(() =>
{
    quests.length = 0;
    Battle.enemyPokemon = () => enemy;
    App.game.breeding.eggList = [() => ({ isNone: () => false, canHatch: () => false })];
    App.game.party.caughtPokemon = [{ level: 1 }];
    App.game.badgeCase = { maxLevel: () => 100 };
    App.game.farming.plotList = [];
    App.game.underground = {
        canAccess: () => true, mine: { timeUntilDiscovery: 0 },
        tools: { getTool: () => ({ canUseTool: () => true }) },
        battery: { charges: 0, maxCharges: 10 }
    };
    AutomationUnderground.__internal__innerMiningLoop = null;
    manager.mutation = null;
    storage.setValue(manager.featureKey, true);
    storage.setValue(manager.orderKey, "Combat,Hatchery");
    App.game.gameState = GameConstants.GameState.fighting;
    App.game.party.calculateClickAttack = () => 18000;
    oak.deactivateAll();
    oak.__maxActiveCount = 1;
    oak.itemList.forEach(item => item.__isUnlocked = true);
});

test("An unnecessary helmet stays off even after another update", () =>
{
    oak.activate(OakItemType.Rocky_Helmet);
    manager.update();
    manager.update();
    expect(active()).toEqual([OakItemType.Magma_Stone]);
});

test("Combat keeps the helmet if its bonus makes a one-click defeat possible", () =>
{
    const helmet = oak.itemList[OakItemType.Rocky_Helmet];
    helmet.calculateBonus = () => 2;
    App.game.party.calculateClickAttack = () => helmet.isActive ? 200 : 100;
    manager.update();
    manager.update();
    expect(active()).toEqual([OakItemType.Rocky_Helmet]);
});

test("Quest priorities temporarily override farming and skip locked items", () =>
{
    App.game.farming.plotList = [growing];
    storage.setValue(manager.orderKey, "Farming,Mining");
    oak.itemList[OakItemType.Sprayduck].__isUnlocked = false;
    quests.push(new class HatchEggsQuest {}());
    oak.__maxActiveCount = 2;
    manager.update();
    expect(active()).toEqual([OakItemType.Exp_Share, OakItemType.Magma_Stone]);
    quests.pop();
    manager.update();
    expect(active()).toEqual([OakItemType.Squirtbottle, OakItemType.Sprinklotad]);
});

test("Mutation restrictions precede quest requirements and OFF preserves manual choices", () =>
{
    quests.push(new class UseOakItemQuest { item = OakItemType.Rocky_Helmet; }());
    manager.update();
    expect(active()).toEqual([OakItemType.Rocky_Helmet]);
    manager.setMutation({ forbiddenOakItems: [OakItemType.Rocky_Helmet] });
    expect(active()).toEqual([OakItemType.Magma_Stone]);
    storage.setValue(manager.featureKey, false);
    oak.deactivateAll();
    oak.activate(OakItemType.Magic_Ball);
    manager.setMutation(null);
    expect(active()).toEqual([OakItemType.Magic_Ball]);
});

import "tst/stubs/observable.stub.js";

test.each([true, false])("Magic Ball is active at the rate calculation and restored after success=%s", success =>
{
    const catching = observable(false);
    catching.subscribe(value => manager.onCapture(value));
    oak.__maxActiveCount = 2;
    oak.activate(OakItemType.Rocky_Helmet);
    oak.activate(OakItemType.Magma_Stone);
    const before = active();
    catching(true);
    expect(active()).toEqual([OakItemType.Magic_Ball, OakItemType.Magma_Stone]);
    manager.update();
    if (success) expect(oak.itemList[OakItemType.Magic_Ball].isActive).toBe(true);
    catching(false);
    expect(active()).toEqual(before);
});

test("A free slot is released and a pre-equipped Magic Ball stays equipped", () =>
{
    manager.onCapture(true);
    expect(active()).toEqual([OakItemType.Magic_Ball]);
    manager.onCapture(false);
    expect(active()).toEqual([]);
    oak.activate(OakItemType.Magic_Ball);
    manager.onCapture(true);
    manager.onCapture(false);
    expect(active()).toEqual([OakItemType.Magic_Ball]);
});

test("Capture borrows the lowest priority slot and restores it even if disabled mid-throw", () =>
{
    oak.__maxActiveCount = 2;
    manager.update();
    manager.onCapture(true);
    expect(active()).toEqual([OakItemType.Magic_Ball, OakItemType.Magma_Stone]);
    storage.setValue(manager.featureKey, false);
    manager.onCapture(false);
    expect(active()).toEqual([OakItemType.Exp_Share, OakItemType.Magma_Stone]);
    manager.onCapture(true);
    expect(active()).toEqual([OakItemType.Exp_Share, OakItemType.Magma_Stone]);
    manager.onCapture(false);
});

test.each(["gym", "battleFrontier", "dungeon", "temporaryBattle"])("Skip Shiny Charm against trainers in %s", state =>
{
    storage.setValue(manager.orderKey, "Shinies,Hatchery");
    manager.update();
    expect(active()).toEqual([OakItemType.Shiny_Charm]);
    App.game.gameState = GameConstants.GameState[state];
    Battle.enemyPokemon = () => ({ ...enemy, encounterType: EncounterType.trainer });
    manager.update();
    expect(active()).toEqual([state === "temporaryBattle" ? OakItemType.Exp_Share : OakItemType.Magma_Stone]);
    App.game.gameState = GameConstants.GameState.dungeon;
    Battle.enemyPokemon = () => ({ ...enemy, encounterType: EncounterType.dungeon });
    manager.update();
    expect(active()).toEqual([OakItemType.Shiny_Charm]);
});

test("Hatchery prefers Magma Stone and falls back to EXP Share when locked", () =>
{
    storage.setValue(manager.orderKey, "Hatchery");
    manager.update();
    expect(active()).toEqual([OakItemType.Magma_Stone]);
    oak.itemList[OakItemType.Magma_Stone].__isUnlocked = false;
    manager.update();
    expect(active()).toEqual([OakItemType.Exp_Share]);
});

test("Egg steps use the current loadout and only hatching borrows the charm", () =>
{
    App.game.gameState = GameConstants.GameState.gym;
    storage.setValue(manager.orderKey, "Shinies,Hatchery");
    manager.update();
    const egg = {
        updateShinyChance: active,
        hatch() {
            expect(active()).toEqual([OakItemType.Shiny_Charm]);
            throw new Error("interrupted");
        }
    };
    manager.installHatchHook(egg);
    expect(egg.updateShinyChance()).toEqual([OakItemType.Magma_Stone]);
    expect(() => egg.hatch()).toThrow("interrupted");
    expect(active()).toEqual([OakItemType.Magma_Stone]);
    storage.setValue(manager.featureKey, false);
    const disabled = { hatch: active };
    manager.installHatchHook(disabled);
    expect(disabled.hatch()).toEqual([OakItemType.Magma_Stone]);
});

test("Idle slots go to other activities and combat priorities return on the next fight", () =>
{
    storage.setValue(manager.orderKey, "Combat,Money,Catching,Hatchery,Farming");
    App.game.party.calculateClickAttack = () => 10;
    oak.__maxActiveCount = 5;
    manager.update();
    const before = active();
    expect(before).toEqual([OakItemType.Magic_Ball, OakItemType.Amulet_Coin, OakItemType.Rocky_Helmet,
        OakItemType.Exp_Share, OakItemType.Magma_Stone]);
    App.game.farming.plotList = [growing];
    App.game.gameState = GameConstants.GameState.town;
    manager.update();
    expect(active()).toEqual([OakItemType.Sprayduck,
        OakItemType.Squirtbottle, OakItemType.Sprinklotad]);
    App.game.gameState = GameConstants.GameState.fighting;
    manager.update();
    expect(active()).toEqual(before);
});

test("Defeated opponents and dungeon exploration do not count as active battles", () =>
{
    AutomationUnderground.__internal__innerMiningLoop = 1;
    storage.setValue(manager.orderKey, "Money,Mining");
    Battle.enemyPokemon = () => ({ isAlive: () => false });
    manager.update();
    expect(active()).toEqual([OakItemType.Cell_Battery]);
    App.game.gameState = GameConstants.GameState.dungeon;
    Battle.enemyPokemon = () => ({ ...enemy, encounterType: EncounterType.dungeon });
    DungeonRunner.fighting = () => false;
    manager.update();
    expect(active()).toEqual([OakItemType.Cell_Battery]);
    DungeonRunner.fighting = () => true;
    manager.update();
    expect(active()).toEqual([OakItemType.Amulet_Coin]);
});

test.each(["town", "idle", "paused", "shop"])("Clear all twelve items when inactive in %s", state =>
{
    oak.__maxActiveCount = 12;
    oak.itemList.forEach(item => oak.activate(item.name));
    App.game.gameState = GameConstants.GameState[state];
    quests.push(new class UseOakItemQuest { item = OakItemType.Exp_Share; }());
    manager.update();
    expect(active()).toEqual([]);
});

test("No steps, rewards, XP or capture available leaves only the wild shiny bonus", () =>
{
    oak.__maxActiveCount = 12;
    App.game.breeding.eggList = [() => ({ isNone: () => false, canHatch: () => true })];
    App.game.party.caughtPokemon[0].level = 100;
    Battle.enemyPokemon = () => ({ ...enemy, catchRate: 0, reward: null });
    manager.update();
    expect(active()).toEqual([OakItemType.Shiny_Charm]);
    App.game.breeding.eggList = [];
    Battle.enemyPokemon = () => null;
    manager.update();
    expect(active()).toEqual([]);
});

test("Farm bonuses follow growth and mulch independently", () =>
{
    oak.__maxActiveCount = 12;
    App.game.gameState = GameConstants.GameState.town;
    App.game.farming.plotList = [{ ...growing, stage: () => PlotStage.Berry, mulchTimeLeft: 0 }];
    manager.update();
    expect(active()).toEqual([OakItemType.Squirtbottle]);
    App.game.farming.plotList = [{ ...growing, isEmpty: () => true }];
    manager.update();
    expect(active()).toEqual([OakItemType.Sprinklotad]);
});

test("Mining bonuses stop when tools run out or a layer is being discovered", () =>
{
    oak.__maxActiveCount = 12;
    App.game.gameState = GameConstants.GameState.town;
    AutomationUnderground.__internal__innerMiningLoop = 1;
    manager.update();
    expect(active()).toEqual([OakItemType.Cell_Battery, OakItemType.Explosive_Charge, OakItemType.Treasure_Scanner]);
    App.game.underground.tools.getTool = type => ({ canUseTool: () => type === UndergroundToolType.Hammer });
    manager.update();
    expect(active()).toEqual([OakItemType.Cell_Battery, OakItemType.Treasure_Scanner]);
    App.game.underground.mine.timeUntilDiscovery = 10;
    manager.update();
    expect(active()).toEqual([]);
});

import "src/lib/Triggers.js";

const Settings = { getSetting: () => ({ value: true }) };

test.each([true, false])("A full battery frees its slot even when discharge availability is %s", ready =>
{
    storage.setValue(manager.orderKey, "Mining");
    AutomationUnderground.__internal__innerMiningLoop = 1;
    const battery = App.game.underground.battery;
    battery.canDischarge = () => ready;
    manager.update();
    expect(active()).toEqual([OakItemType.Cell_Battery]);
    battery.charges = battery.maxCharges;
    manager.update();
    expect(active()).toEqual([OakItemType.Explosive_Charge]);
    battery.charges = 0;
    manager.update();
    expect(active()).toEqual([OakItemType.Cell_Battery]);
});

test("Mining discharges on startup and as soon as allowed without tools or Oak Items", () =>
{
    jest.useFakeTimers();
    const mine = App.game.underground;
    storage.setValue(manager.featureKey, false);
    App.game.statistics.secondsPlayed = observable(0);
    mine.tools.getTool = () => ({ canUseTool: observable(false) });
    const ready = observable(true);
    mine.battery.canDischarge = ready;
    mine.battery.discharge = jest.fn(() => ready(false));
    try
    {
        AutomationUnderground.toggleAutoMining(true);
        expect(mine.battery.discharge).toHaveBeenCalledTimes(1);
        ready(true);
        jest.advanceTimersByTime(0);
        expect(mine.battery.discharge).toHaveBeenCalledTimes(2);
        expect(active()).toEqual([]);
        AutomationUnderground.toggleAutoMining(false);
        ready(true);
        jest.advanceTimersByTime(0);
        expect(mine.battery.discharge).toHaveBeenCalledTimes(2);
    }
    finally
    {
        AutomationUnderground.toggleAutoMining(false);
        clearInterval(AutomationUnderground.__internal__innerMiningLoop);
        AutomationUnderground.__internal__innerMiningLoop = null;
        jest.useRealTimers();
    }
});
