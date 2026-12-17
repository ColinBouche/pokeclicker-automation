class AutomationBattleItems
{
    static items = ["xAttack", "xClick", "Lucky_egg", "Token_collector", "Dowsing_machine", "Lucky_incense"];
    static flutes = ["Yellow_Flute", "Black_Flute", "Time_Flute", "Red_Flute", "White_Flute", "Blue_Flute"];

    static featureKey = "BattleItems-Enabled";
    static enabled = new Set();
    static managed = new Set();
    static watcher = null;

    static initialize(step)
    {
        if (step === Automation.InitSteps.BuildMenu)
        {
            const menu = Automation.Menu;
            const storage = Automation.Utils.LocalStorage;
            const container = document.createElement("div");
            menu.AutomationButtonsDiv.appendChild(container);
            container.style.paddingTop = "1px";

            // Preserve selections made before the master switch was introduced.
            storage.setDefaultValue(this.featureKey, this.selectedNames().length > 0);
            const master = menu.addAutomationButton("Battle Items", this.featureKey,
                "Use selected battle items and flutes when needed.", container);
            master.addEventListener("click", () => this.configure());

            const panel = menu.addSettingPanel(container);
            menu.addSeparator(container);
            const title = menu.createTitleElement("Auto Battle Items");
            title.style.marginBottom = "10px";
            panel.appendChild(title);
            for (const [label, group] of [["Battle Items", this.items], ["Flutes", this.flutes]])
            {
                const tab = menu.addTabElement(panel, label, "automationBattleItemsSettings");
                for (const name of group)
                {
                    const item = ItemList[name];
                    const key = "BattleItems-" + name;
                    storage.setDefaultValue(key, false);
                    const row = document.createElement("div");
                    row.style.cssText = "display:flex;align-items:center;gap:8px;padding:3px 0";
                    row.classList.add("hasAutomationTooltip", "toggleAutomationTooltip", "battleItemTooltip");
                    // Flute descriptions include the current achievement bonus.
                    const refreshTooltip = () => row.setAttribute("automation-tooltip-text", item.getDescription());
                    refreshTooltip();
                    row.addEventListener("mouseenter", refreshTooltip);
                    const icon = document.createElement("img");
                    icon.src = item.image;
                    icon.height = 25;
                    icon.alt = "";
                    const button = menu.addLocalStorageBoundToggleButton(key);
                    button.addEventListener("click", () => this.configure());
                    row.append(button, icon, item.displayName);
                    tab.appendChild(row);
                }
            }
        }
        else if (step === Automation.InitSteps.Finalize)
        {
            this.configure();
        }
    }

    static selectedNames()
    {
        const names = [...this.items, ...this.flutes];
        return names.filter(name => Automation.Utils.LocalStorage.getValue("BattleItems-" + name) === "true");
    }

    static configure()
    {
        const storage = Automation.Utils.LocalStorage;
        this.enabled = new Set(storage.getValue(this.featureKey) === "true" ? this.selectedNames() : []);
        this.watcher?.dispose();
        this.watcher = null;
        for (const name of this.flutes)
        {
            if (storage.getValue("BattleItems-Managed-" + name) === "true") this.managed.add(name);
        }
        this.stopUnusedFlutes(this.enabled);
        if (this.enabled.size)
        {
            this.watcher = AutomationTriggers.watch([App.game._gameState, Battle.enemyPokemon, Battle.catching,
                DungeonRunner.fighting, GymRunner.running, TemporaryBattleRunner.running, BattleFrontierRunner.started],
                () => this.update(), { initial: true, everySeconds: 1 });
        }
    }

    // Estimate a full loadout without changing inventory, gem balances or live effects.
    static projectedAttackBonuses()
    {
        const available = name => this.enabled.has(name) && !player.effectList[name]() && player.itemList[name]() > 0;
        const result = { clickAttack: 1, pokemonAttack: 1, gemTypes: new Set(FluteEffectRunner.activeGemTypes()) };
        if (!App.game.challenges.list.disableBattleItems.active())
        {
            if (available("xClick")) result.clickAttack *= ItemList.xClick.multiplyBy;
            if (available("xAttack")) result.pokemonAttack *= ItemList.xAttack.multiplyBy;
        }

        // Every flute also boosts Pokémon matching its gem types. Give the
        // direct attack bonuses first choice when gems limit the loadout.
        const active = this.flutes.filter(name => player.effectList[name]());
        for (const name of this.flutes)
        {
            if (!available(name) || !this.canAddFlute(name, active)) continue;
            active.push(name);
            const flute = ItemList[name];
            if (name === "Yellow_Flute") result.pokemonAttack *= flute.getMultiplier();
            if (name === "Black_Flute") result.clickAttack *= flute.getMultiplier();
            for (const type of flute.gemTypes) result.gemTypes.add(PokemonType[type]);
        }
        return result;
    }

    static canAddFlute(name, active)
    {
        const cost = active.length + 1;
        return [...active, name].every(other => FluteEffectRunner.getLowestGem(other) > cost);
    }

    static stopUnusedFlutes(needed)
    {
        for (const name of this.managed)
        {
            if (player.effectList[name]())
            {
                if (needed.has(name)) continue;
                // The normal use check requires spare gems even when turning a flute off.
                FluteEffectRunner.removeEffect(name);
            }
            this.managed.delete(name);
            Automation.Utils.LocalStorage.unsetValue("BattleItems-Managed-" + name);
        }
    }

    static update()
    {
        const game = App.game;
        const states = GameConstants.GameState;
        const route = game.gameState === states.fighting;
        const dungeon = game.gameState === states.dungeon;
        const gym = game.gameState === states.gym && GymRunner.running();
        const temporary = game.gameState === states.temporaryBattle && TemporaryBattleRunner.running();
        const frontier = game.gameState === states.battleFrontier && BattleFrontierRunner.started();
        const enemy = Battle.enemyPokemon();
        const fighting = enemy?.isAlive() && (route || gym || temporary || frontier || (dungeon && DungeonRunner.fighting()));
        const catching = (route || dungeon || temporary) && Battle.catching() && enemy && !enemy.isAlive();
        const attackFlutes = new Set();
        const want = name => this.enabled.has(name);
        const use = name =>
        {
            if (want(name) && !game.challenges.list.disableBattleItems.active()
                && !player.effectList[name]() && player.itemList[name]() > 0)
            {
                return ItemHandler.useItem(name, 1);
            }
            return false;
        };

        if (catching) use("Token_collector");
        if (dungeon || (route && enemy && pokemonMap[enemy.name]?.heldItem)) use("Dowsing_machine");
        if (fighting)
        {
            if (want("Lucky_egg") && enemy.exp > 0 && game.party.caughtPokemon.some(p => p.level < game.badgeCase.maxLevel()))
                use("Lucky_egg");
            if ((enemy.reward.currency === GameConstants.Currency.money && enemy.reward.amount > 0)
                || (gym && GymBattle.gym.moneyReward > 0)) use("Lucky_incense");
            this.planDamage(enemy, frontier, attackFlutes, use);
        }

        // A Set preserves activation order when gems are too low to run every flute.
        const needed = new Set();
        if (want("Time_Flute"))
        {
            const timer = dungeon ? DungeonRunner : gym ? GymRunner : temporary ? TemporaryBattleRunner : null;
            const chamber = game.purifyChamber;
            if ((timer && (attackFlutes.size > 0 || timer.timeLeft() / timer.timeBonus() < 10000))
                || (fighting && enemy.exp > 0 && chamber.currentFlow() < chamber.flowNeeded()
                    && game.party.hasShadowPokemon() && PurifyChamber.requirements.isCompleted()))
                needed.add("Time_Flute");
        }

        for (const flute of attackFlutes) needed.add(flute);
        if (route || dungeon) needed.add("White_Flute");
        if (catching && want("Blue_Flute") && enemy.ep > 0
            && game.party.getPokemon(enemy.id)?.pokerus >= GameConstants.Pokerus.Contagious) needed.add("Blue_Flute");
        if (fighting && !temporary && want("Red_Flute")
            && game.breeding.eggList.some(slot => !slot().isNone() && !slot().canHatch())) needed.add("Red_Flute");

        this.stopUnusedFlutes(needed);
        for (const name of needed)
        {
            if (!want(name) || player.effectList[name]() || !player.itemList[name]()) continue;
            const active = this.flutes.filter(other => player.effectList[other]());
            if (!this.canAddFlute(name, active)) continue;
            if (ItemHandler.useItem(name, 1))
            {
                this.managed.add(name);
                Automation.Utils.LocalStorage.setValue("BattleItems-Managed-" + name, true);
            }
        }
    }

    static planDamage(enemy, frontier, needed, use)
    {
        const party = App.game.party;
        const hp = enemy.health();
        const clicking = !frontier && Automation.Click.isFeatureActive();
        const attacks = [
            ["xClick", "Black_Flute", () => clicking ? party.calculateClickAttack() : 0],
            ["xAttack", "Yellow_Flute", () => frontier
                ? party.calculatePokemonAttack(enemy.type1, enemy.type2, true, GameConstants.Region.none, false, false, WeatherType.Clear)
                : party.calculatePokemonAttack(enemy.type1, enemy.type2)]
        ];
        if (!attacks.some(([item, flute]) => this.enabled.has(item) || this.enabled.has(flute))) return;

        // Discount our own flute so its bonus doesn't cause repeated on/off cycles.
        const damage = ([, flute, calculate]) => calculate() /
            (this.managed.has(flute) && player.effectList[flute]() ? ItemList[flute].getMultiplier() : 1);
        const values = attacks.map(damage);
        if (values[0] >= hp || (!clicking && values[1] >= hp)) return;

        const interval = Math.max(50, Number(Automation.Utils.LocalStorage.getValue(Automation.Click.Settings.ClickInterval)) || 50);
        const clicksPerAttack = clicking ? Math.floor(GameConstants.BATTLE_TICK / interval) : 0;
        const savesHit = (index, bonus) =>
        {
            const attack = values[index];
            if (attack <= 0) return false;
            const boostedHits = Math.ceil(hp / (attack * bonus));
            if (boostedHits >= Math.ceil(hp / attack)) return false;

            // Even a single lethal party hit can be slower than several clicks.
            if (index === 0 && values[1] >= hp)
            {
                const state = App.game.gameState;
                const states = GameConstants.GameState;
                const battle = state === states.gym ? GymBattle : state === states.dungeon ? DungeonBattle
                    : state === states.temporaryBattle ? TemporaryBattleBattle : Battle;
                return boostedHits * interval < GameConstants.BATTLE_TICK - battle.counter;
            }
            return true;
        };
        const clicksFinishFirst = () => clicksPerAttack * values[0] >= hp;
        for (const [index, [item]] of attacks.entries())
        {
            if (item === "xAttack" && clicksFinishFirst()) continue;
            if (savesHit(index, ItemList[item].multiplyBy) && use(item))
            {
                values[index] = damage(attacks[index]);
                if (values[0] >= hp) return;
            }
        }
        for (const [index, [, flute]] of attacks.entries())
        {
            if (flute === "Yellow_Flute" && clicksFinishFirst()) continue;
            const bonus = ItemList[flute].getMultiplier();
            if (this.enabled.has(flute) && savesHit(index, bonus))
            {
                needed.add(flute);
                if (values[index] * bonus >= hp && (player.effectList[flute]()
                    || (player.itemList[flute]() && FluteEffectRunner.getLowestGem(flute) > FluteEffectRunner.numActiveFlutes() + 1))) break;
            }
        }
    }
}
