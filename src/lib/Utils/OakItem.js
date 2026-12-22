class AutomationUtilsOakItem
{
    static featureKey = "OakItems-Enabled";
    static orderKey = "OakItems-Priorities";
    static mutation = null;
    static activities = {
        Combat: [OakItemType.Rocky_Helmet],
        Hatchery: [OakItemType.Magma_Stone, OakItemType.Exp_Share],
        Shinies: [OakItemType.Shiny_Charm],
        Catching: [OakItemType.Magic_Ball],
        Money: [OakItemType.Amulet_Coin],
        Farming: [OakItemType.Sprayduck, OakItemType.Squirtbottle, OakItemType.Sprinklotad],
        Mining: [OakItemType.Cell_Battery, OakItemType.Explosive_Charge, OakItemType.Treasure_Scanner]
    };

    static initialize(step)
    {
        if (step === Automation.InitSteps.Finalize)
        {
            // prepareCatch reads the catch bonus immediately after setting catching(true).
            // A deferred AutomationTriggers callback would miss the throw.
            Battle.catching.subscribe(catching => this.onCapture(catching));
            this.installHatchHook(Egg.prototype);
            // Do not wait for the throttled refresh when a trainer fight starts or ends.
            let trainer = this.isTrainerBattle();
            const checkTrainer = () =>
            {
                const current = this.isTrainerBattle();
                if (trainer === current) return;
                trainer = current;
                this.update();
            };
            App.game._gameState.subscribe(checkTrainer);
            Battle.enemyPokemon.subscribe(checkTrainer);
            // A full battery can be blocked from discharging until the next layer.
            const battery = App.game.underground.battery;
            const batteryFull = ko.pureComputed(() => battery.charges >= battery.maxCharges);
            AutomationTriggers.watch([batteryFull, App.game._gameState, App.game.quests.currentQuests, Battle.enemyPokemon,
                Battle.catching, DungeonRunner.fighting, GymRunner.running, TemporaryBattleRunner.running,
                BattleFrontierRunner.started, App.game.statistics.totalPokemonDefeated,
                ...App.game.breeding.eggList, ...App.game.farming.plotList.map(plot => plot.stage)],
                () => this.update(), { everySeconds: 5, minDelay: 500 });
            this.update();
            return;
        }
        if (step !== Automation.InitSteps.BuildMenu) return;

        const storage = Automation.Utils.LocalStorage;
        const farming = storage.getValue("Farming-OakItemLoadoutUpdate") === "true";
        storage.setDefaultValue(this.featureKey, farming || storage.getValue("Focus-OakItemLoadoutUpdate") === "true");
        storage.setDefaultValue(this.orderKey, farming ? "Farming" : "");

        const menu = Automation.Menu;
        const container = document.createElement("div");
        menu.AutomationButtonsDiv.appendChild(container);
        const toggle = menu.addAutomationButton("Oak Items", this.featureKey,
            "Equip by activity priority and switch to Magic Ball during captures.", container);
        toggle.addEventListener("click", () => this.update());
        const panel = menu.addSettingPanel(container);
        menu.addSeparator(container);
        panel.appendChild(menu.createTitleElement("Oak Items"));
        const hint = document.createElement("div");
        hint.style.cssText = "font-size:13px;line-height:1.45;text-align:left;margin:6px 0";
        hint.append("Only useful items are equipped, in priority order.", document.createElement("br"),
            "Farm mutations and Focus on quests take priority.");
        panel.appendChild(hint);
        const list = document.createElement("div");
        list.style.cssText = "width:350px;text-align:left;line-height:1.3";
        panel.appendChild(list);
        const render = () =>
        {
            list.replaceChildren();
            const order = this.order();
            order.forEach((name, index) =>
            {
                const row = document.createElement("div");
                row.style.cssText = "display:grid;grid-template-columns:1fr 28px 28px;align-items:center;"
                    + "gap:5px;padding:7px 0;border-top:1px solid #ffffff26";
                const label = document.createElement("div");
                const title = document.createElement("strong");
                title.textContent = name;
                const details = document.createElement("small");
                details.style.cssText = "display:flex;flex-wrap:wrap;gap:3px 10px;margin-top:3px;color:#d4dfef;font-size:12px";
                for (const id of this.activities[name])
                {
                    const item = App.game.oakItems.itemList[id];
                    if (!item) continue;
                    const entry = document.createElement("span");
                    entry.style.cssText = "display:inline-flex;align-items:center;gap:4px;white-space:nowrap";
                    const icon = document.createElement("img");
                    icon.src = `assets/images/oakitems/${OakItemType[id]}.png`;
                    icon.width = icon.height = 20;
                    icon.alt = "";
                    icon.onerror = () => icon.hidden = true;
                    entry.append(icon, item.displayName);
                    details.appendChild(entry);
                }
                label.append(title, details);
                row.appendChild(label);
                for (const delta of [-1, 1])
                {
                    const button = document.createElement("button");
                    button.className = "btn btn-sm btn-secondary";
                    button.style.cssText = "padding:0;height:28px;font-size:16px;line-height:1";
                    button.textContent = delta < 0 ? "↑" : "↓";
                    button.title = "Move " + name + (delta < 0 ? " up" : " down");
                    button.setAttribute("aria-label", button.title);
                    button.disabled = !order[index + delta];
                    button.onclick = () =>
                    {
                        order.splice(index, 1);
                        order.splice(index + delta, 0, name);
                        storage.setValue(this.orderKey, order.join(","));
                        render();
                        this.update();
                    };
                    row.appendChild(button);
                }
                list.appendChild(row);
            });
        };
        render();
    }

    static order()
    {
        const saved = Automation.Utils.LocalStorage.getValue(this.orderKey)?.split(",") ?? [];
        const names = Object.keys(this.activities);
        return [...new Set([...saved.filter(name => names.includes(name)), ...names])];
    }

    static setMutation(strategy)
    {
        if (!strategy && !this.mutation) return;
        this.mutation = strategy;
        this.update();
    }

    static get forbiddenItems()
    {
        return this.mutation?.forbiddenOakItems ?? [];
    }

    static questActivities = {
        GainFarmPointsQuest: "Farming", HarvestBerriesQuest: "Farming",
        MineItemsQuest: "Mining", MineLayersQuest: "Mining",
        HatchEggsQuest: "Hatchery", CatchShiniesQuest: "Shinies", GainMoneyQuest: "Money",
        CapturePokemonsQuest: "Catching", CapturePokemonTypesQuest: "Catching",
        CatchShadowsQuest: "Catching", GainTokensQuest: "Catching", UsePokeballQuest: "Catching",
        DefeatGymQuest: "Combat", DefeatDungeonQuest: "Combat",
        DefeatPokemonsQuest: "Combat", GainGemsQuest: "Combat"
    };

    static needsHelmet()
    {
        const states = GameConstants.GameState;
        if (![states.fighting, states.gym, states.dungeon, states.temporaryBattle].includes(App.game.gameState)) return false;
        const hp = Battle.enemyPokemon()?.maxHealth();
        if (!hp) return false;

        // Compare without the equipped bonus to avoid oscillating near the one-click threshold.
        const helmet = App.game.oakItems.itemList[OakItemType.Rocky_Helmet];
        const bonus = helmet.isActive ? App.game.oakItems.calculateBonus(OakItemType.Rocky_Helmet) : 1;
        return Math.floor(App.game.party.calculateClickAttack() / bonus) < hp;
    }

    static captureSwap = null;
    static catching = false;
    static equippedPriority = [];

    static isTrainerBattle()
    {
        const state = App.game.gameState;
        const states = GameConstants.GameState;
        return state === states.gym || state === states.battleFrontier
            || ((state === states.dungeon || state === states.temporaryBattle)
                && Battle.enemyPokemon()?.encounterType === EncounterType.trainer);
    }

    static installHatchHook(prototype)
    {
        // Only the extra baby roll benefits at hatch time. Leave step bonuses
        // entirely to the equipped loadout.
        const hatch = prototype.hatch;
        if (typeof hatch !== "function") return;
        const manager = this;
        prototype.hatch = function(...args)
        {
            const restore = manager.borrowItem(OakItemType.Shiny_Charm);
            try
            {
                return hatch.apply(this, args);
            }
            finally
            {
                restore?.();
            }
        };
    }

    static isUseful(id, fighting, questRequired)
    {
        const game = App.game;
        const state = game.gameState;
        const states = GameConstants.GameState;
        const plots = game.farming.plotList;
        switch (id)
        {
            case OakItemType.Rocky_Helmet:
                return fighting && !game.challenges.list.disableClickAttack.active()
                    && (questRequired || this.needsHelmet());
            case OakItemType.Magic_Ball:
                return fighting && Battle.enemyPokemon().catchRate > 0;
            case OakItemType.Exp_Share:
                return fighting && Battle.enemyPokemon().exp > 0
                    && (questRequired || game.party.caughtPokemon.some(p => p.level < game.badgeCase.maxLevel()));
            case OakItemType.Amulet_Coin:
            {
                if (!fighting) return false;
                const reward = Battle.enemyPokemon().reward;
                return (reward?.currency === GameConstants.Currency.money && reward.amount > 0)
                    || (state === states.gym && GymBattle.gym.moneyReward > 0);
            }
            case OakItemType.Magma_Stone:
                return (state === states.safari || (fighting && state !== states.temporaryBattle))
                    && game.breeding.eggList.some(slot => !slot().isNone() && !slot().canHatch());
            case OakItemType.Shiny_Charm:
                return state === states.safari || (fighting && !this.isTrainerBattle());
            case OakItemType.Sprayduck:
                return plots.some(plot => !plot.isEmpty() && plot.stage() < PlotStage.Berry);
            case OakItemType.Squirtbottle:
                return plots.some(plot => !plot.isEmpty());
            case OakItemType.Sprinklotad:
                return plots.some(plot => plot.mulchTimeLeft > 0);
            case OakItemType.Cell_Battery:
            case OakItemType.Explosive_Charge:
            case OakItemType.Treasure_Scanner:
                return Automation.Underground?.canUseOakItem(id) ?? false;
            default:
                return false;
        }
    }

    static inCombat()
    {
        const state = App.game.gameState;
        const states = GameConstants.GameState;
        const running = state === states.fighting
            || (state === states.dungeon && DungeonRunner.fighting())
            || (state === states.gym && GymRunner.running())
            || (state === states.temporaryBattle && TemporaryBattleRunner.running())
            || (state === states.battleFrontier && BattleFrontierRunner.started());
        return running && Battle.enemyPokemon()?.isAlive();
    }

    static onCapture(catching)
    {
        this.catching = catching;
        if (catching)
        {
            this.captureSwap ??= this.borrowItem(OakItemType.Magic_Ball);
        }
        else
        {
            this.captureSwap?.();
            this.captureSwap = null;
        }
    }

    static borrowItem(id)
    {
        const oak = App.game.oakItems;
        if (this.captureSwap || Automation.Utils.LocalStorage.getValue(this.featureKey) !== "true"
            || oak.itemList[id].isActive || !oak.itemList[id].isUnlocked() || !oak.maxActiveCount()
            || this.forbiddenItems.includes(id) || App.game.challenges.list.disableOakItems?.active()) return null;

        const active = oak.itemList.filter(item => item.isActive).map(item => item.name);
        let replaced = null;
        if (active.length >= oak.maxActiveCount())
        {
            // Click damage is irrelevant during an egg roll or a throw.
            replaced = active.includes(OakItemType.Rocky_Helmet) ? OakItemType.Rocky_Helmet
                : active.find(id => !this.equippedPriority.includes(id))
                    ?? this.equippedPriority.findLast(id => active.includes(id));
            oak.deactivate(replaced);
        }
        oak.activate(id);
        const restore = () =>
        {
            oak.deactivate(id);
            if (replaced != null) oak.activate(replaced);
        };
        if (oak.itemList[id].isActive) return restore;
        restore();
        return null;
    }

    static update()
    {
        if (Automation.Utils.LocalStorage.getValue(this.featureKey) !== "true") return;
        if (this.catching) return;
        const oak = App.game.oakItems;
        const quests = Automation.Focus?.Quests.oakQuests() ?? [];
        const required = [this.mutation?.oakItemToEquip,
            ...quests.filter(q => q.constructor.name === "UseOakItemQuest").map(q => q.item)];
        const activities = [...quests.map(q => this.questActivities[q.constructor.name]), ...this.order()];
        const candidates = new Set([...required, ...activities.flatMap(name => this.activities[name] ?? [])]);
        const fighting = this.inCombat();
        const wanted = new Set();
        for (const id of candidates)
        {
            if (wanted.size >= oak.maxActiveCount()) break;
            if (id == null || this.forbiddenItems.includes(id) || !oak.itemList[id]?.isUnlocked()) continue;
            // A mutation can explicitly require an otherwise idle item. Quest
            // preferences only apply while the corresponding activity is running.
            if (id !== this.mutation?.oakItemToEquip && !this.isUseful(id, fighting, required.includes(id))) continue;
            wanted.add(id);
        }

        this.equippedPriority = [...wanted];
        for (const [id, item] of oak.itemList.entries())
        {
            if (item?.isActive && !wanted.has(id)) oak.deactivate(id);
        }
        for (const id of wanted)
        {
            if (!oak.itemList[id].isActive) oak.activate(id);
        }
    }
}
