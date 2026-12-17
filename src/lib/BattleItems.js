class AutomationBattleItems
{
    static items = {
        xClick: "Boost Auto Attack clicks when it saves a hit.",
        xAttack: "Boost Pokémon attack when it saves a hit.",
        Lucky_egg: "Boost experience while a Pokémon is below the level cap.",
        Lucky_incense: "Boost money rewards from battles and gyms.",
        Token_collector: "Boost Dungeon Tokens during a catch attempt.",
        Dowsing_machine: "Boost dungeon loot and held item drops on routes."
    };

    static flutes = {
        Black_Flute: "Boost Auto Attack clicks when it saves a hit.",
        Yellow_Flute: "Boost Pokémon attack when it saves a hit.",
        Time_Flute: "Extend a battle timer below 10 seconds or boost Flow while charging the Purify Chamber.",
        Red_Flute: "Boost egg steps while eggs still need steps.",
        White_Flute: "Boost shiny rolls on routes and in dungeons.",
        Blue_Flute: "Boost EVs during eligible catch attempts."
    };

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
            menu.addSeparator(container);

            // Preserve selections made before the master switch was introduced.
            storage.setDefaultValue(this.featureKey, this.selectedNames().length > 0);
            const master = menu.addAutomationButton("Battle Items", this.featureKey,
                "Use selected battle items and flutes when needed.", container);
            master.addEventListener("click", () => this.configure());

            const panel = menu.addSettingPanel(container);
            const title = menu.createTitleElement("Auto Battle Items");
            title.style.marginBottom = "10px";
            panel.appendChild(title);
            for (const [label, group] of [["Battle Items", this.items], ["Flutes", this.flutes]])
            {
                const tab = menu.addTabElement(panel, label, "automationBattleItemsSettings");
                for (const [name, tooltip] of Object.entries(group))
                {
                    const key = "BattleItems-" + name;
                    storage.setDefaultValue(key, false);
                    const row = document.createElement("div");
                    row.style.cssText = "display:flex;align-items:center;gap:8px;padding:3px 0";
                    row.classList.add("hasAutomationTooltip", "toggleAutomationTooltip");
                    row.setAttribute("automation-tooltip-text", tooltip);
                    const icon = document.createElement("img");
                    icon.src = ItemList[name].image;
                    icon.height = 25;
                    icon.alt = "";
                    const button = menu.addLocalStorageBoundToggleButton(key);
                    button.addEventListener("click", () => this.configure());
                    row.append(button, icon, ItemList[name].displayName);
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
        const names = [...Object.keys(this.items), ...Object.keys(this.flutes)];
        return names.filter(name => Automation.Utils.LocalStorage.getValue("BattleItems-" + name) === "true");
    }

    static configure()
    {
        const storage = Automation.Utils.LocalStorage;
        this.enabled = new Set(storage.getValue(this.featureKey) === "true" ? this.selectedNames() : []);
        this.watcher?.dispose();
        this.watcher = null;
        for (const name of Object.keys(this.flutes))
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
        const needed = new Set();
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
            this.planDamage(enemy, frontier, needed, use);
        }

        if (route || dungeon) needed.add("White_Flute");
        if (catching && want("Blue_Flute") && enemy.ep > 0
            && game.party.getPokemon(enemy.id)?.pokerus >= GameConstants.Pokerus.Contagious) needed.add("Blue_Flute");
        if (fighting && !temporary && want("Red_Flute")
            && game.breeding.eggList.some(slot => !slot().isNone() && !slot().canHatch())) needed.add("Red_Flute");
        if (want("Time_Flute"))
        {
            const timer = dungeon ? DungeonRunner : gym ? GymRunner : temporary ? TemporaryBattleRunner : null;
            const chamber = game.purifyChamber;
            if ((timer && timer.timeLeft() / timer.timeBonus() < 10000)
                || (fighting && enemy.exp > 0 && chamber.currentFlow() < chamber.flowNeeded()
                    && game.party.hasShadowPokemon() && PurifyChamber.requirements.isCompleted()))
                needed.add("Time_Flute");
        }

        this.stopUnusedFlutes(needed);
        for (const name of needed)
        {
            if (!want(name) || player.effectList[name]() || !player.itemList[name]()) continue;
            const cost = FluteEffectRunner.numActiveFlutes() + 1;
            // Each additional flute raises the cost of every active flute.
            if (Object.keys(this.flutes).some(other => (other === name || player.effectList[other]())
                && FluteEffectRunner.getLowestGem(other) <= cost)) continue;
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
        const savesHit = (attack, bonus) => attack > 0 && Math.ceil(hp / (attack * bonus)) < Math.ceil(hp / attack);
        const values = attacks.map(damage);
        if (values.some(value => value >= hp)) return;
        // With fast clicks the opponent may never see a party attack.
        const clicksPerAttack = clicking ? Math.floor(GameConstants.BATTLE_TICK /
            Math.max(50, Number(Automation.Utils.LocalStorage.getValue(Automation.Click.Settings.ClickInterval)) || 50)) : 0;
        const clicksFinishFirst = () => clicksPerAttack * values[0] >= hp;
        for (const [index, [item]] of attacks.entries())
        {
            if (item === "xAttack" && clicksFinishFirst()) continue;
            if (savesHit(values[index], ItemList[item].multiplyBy) && use(item))
            {
                values[index] = damage(attacks[index]);
                if (values[index] >= hp) return;
            }
        }
        for (const [index, [, flute]] of attacks.entries())
        {
            if (flute === "Yellow_Flute" && clicksFinishFirst()) continue;
            const bonus = ItemList[flute].getMultiplier();
            if (this.enabled.has(flute) && savesHit(values[index], bonus))
            {
                needed.add(flute);
                if (values[index] * bonus >= hp && (player.effectList[flute]()
                    || (player.itemList[flute]() && FluteEffectRunner.getLowestGem(flute) > FluteEffectRunner.numActiveFlutes() + 1))) break;
            }
        }
    }
}
