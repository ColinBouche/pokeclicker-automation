import "tst/imports/Pokeclicker.import.js";
import "tst/stubs/localStorage.stub.js";
import "tst/imports/AutomationUtils.import.js";

const quests = [];
const Automation = { Utils: AutomationUtils, Focus: { Quests: { oakQuests: () => quests } } };
const Battle = { enemyPokemon: () => ({ maxHealth: () => 180 }) };
const manager = Automation.Utils.OakItem;
const storage = Automation.Utils.LocalStorage;
const oak = App.game.oakItems;
const active = () => oak.itemList.filter(item => item.isActive).map(item => item.name);

beforeEach(() =>
{
    quests.length = 0;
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
    expect(active()).toEqual([OakItemType.Exp_Share]);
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
    expect(active()).toEqual([OakItemType.Exp_Share]);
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
    expect(active()).toEqual([OakItemType.Magic_Ball, OakItemType.Exp_Share]);
    storage.setValue(manager.featureKey, false);
    manager.onCapture(false);
    expect(active()).toEqual([OakItemType.Exp_Share, OakItemType.Magma_Stone]);
    manager.onCapture(true);
    expect(active()).toEqual([OakItemType.Exp_Share, OakItemType.Magma_Stone]);
});
