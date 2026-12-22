class AutomationUtilsOakItem
{
    static featureKey = "OakItems-Enabled";
    static orderKey = "OakItems-Priorities";
    static mutation = null;
    static activities = {
        Combat: [OakItemType.Rocky_Helmet],
        Hatchery: [OakItemType.Exp_Share, OakItemType.Magma_Stone],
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
            AutomationTriggers.watch([App.game._gameState, App.game.quests.currentQuests, Battle.enemyPokemon],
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
        panel.append("First activity takes priority. Remaining slots follow the list.");
        panel.append(document.createElement("br"), "Farm mutations and Focus on quests take precedence.");
        const list = document.createElement("div");
        panel.appendChild(list);
        const render = () =>
        {
            list.replaceChildren();
            const order = this.order();
            order.forEach((name, index) =>
            {
                const row = document.createElement("div");
                row.style.cssText = "display:flex;align-items:center;gap:5px;margin-top:5px";
                for (const delta of [-1, 1])
                {
                    const button = document.createElement("button");
                    button.className = "btn btn-sm btn-secondary";
                    button.textContent = delta < 0 ? "↑" : "↓";
                    button.title = "Move " + name + (delta < 0 ? " up" : " down");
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
                const items = this.activities[name].map(id => App.game.oakItems.itemList[id]?.displayName).filter(Boolean);
                const label = document.createElement("div");
                const details = document.createElement("small");
                details.style.display = "block";
                details.textContent = items.join(", ");
                label.append(name, details);
                row.appendChild(label);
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
    static equippedPriority = [];

    static onCapture(catching)
    {
        const oak = App.game.oakItems;
        const ball = OakItemType.Magic_Ball;
        if (!catching)
        {
            if (!this.captureSwap) return;
            const { replaced } = this.captureSwap;
            this.captureSwap = null;
            oak.deactivate(ball);
            if (replaced != null) oak.activate(replaced);
            return;
        }

        if (this.captureSwap || Automation.Utils.LocalStorage.getValue(this.featureKey) !== "true"
            || oak.itemList[ball].isActive || !oak.itemList[ball].isUnlocked() || !oak.maxActiveCount()
            || App.game.challenges.list.disableOakItems?.active()) return;

        const active = oak.itemList.filter(item => item.isActive).map(item => item.name);
        let replaced = null;
        if (active.length >= oak.maxActiveCount())
        {
            // Damage no longer matters once the opponent is defeated.
            replaced = active.includes(OakItemType.Rocky_Helmet) ? OakItemType.Rocky_Helmet
                : active.find(id => !this.equippedPriority.includes(id))
                    ?? this.equippedPriority.findLast(id => active.includes(id));
            oak.deactivate(replaced);
        }
        this.captureSwap = { replaced };
        oak.activate(ball);
        if (!oak.itemList[ball].isActive) this.onCapture(false);
    }

    static update()
    {
        if (this.captureSwap) return;
        if (Automation.Utils.LocalStorage.getValue(this.featureKey) !== "true") return;
        const oak = App.game.oakItems;
        const quests = Automation.Focus?.Quests.oakQuests() ?? [];
        const required = [this.mutation?.oakItemToEquip,
            ...quests.filter(q => q.constructor.name === "UseOakItemQuest").map(q => q.item)];
        const activities = [...quests.map(q => this.questActivities[q.constructor.name]), ...this.order()];
        const candidates = new Set([...required, ...activities.flatMap(name => this.activities[name] ?? [])]);
        const wanted = new Set();
        for (const id of candidates)
        {
            if (wanted.size >= oak.maxActiveCount()) break;
            if (id == null || this.forbiddenItems.includes(id) || !oak.itemList[id]?.isUnlocked()) continue;
            if (id === OakItemType.Rocky_Helmet && !required.includes(id)
                && (App.game.challenges.list.disableClickAttack.active() || !this.needsHelmet())) continue;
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
