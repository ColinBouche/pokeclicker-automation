class AutomationBattleItems
{
    static items = ["xAttack", "xClick", "Lucky_egg", "Token_collector", "Dowsing_machine", "Lucky_incense"];
    static flutes = ["Yellow_Flute", "Black_Flute", "Time_Flute", "Red_Flute", "White_Flute", "Blue_Flute"];

    static featureKey = "BattleItems-Enabled";
    static timePriorityKey = "BattleItems-PrioritizeTimeFlute";
    static timedRun = null;
    static dungeonProgress = null;
    static enemySubscription = null;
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
                if (group === this.flutes)
                {
                    menu.addSeparator(tab);
                    storage.setDefaultValue(this.timePriorityKey, false);
                    const priority = menu.addLabeledAdvancedSettingsToggleButton(
                        "Prioritize Time Flute over damage flutes", this.timePriorityKey,
                        "Less gem used at the cost of slower battles", tab);
                    priority.addEventListener("click", () => this.configure());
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
        if (!this.enabled.size) this.timedRun = null;
        this.enemySubscription?.dispose();
        this.enemySubscription = null;
        if (this.enabled.has("Time_Flute"))
        {
            // Capture replacements synchronously, even when several defeats
            // are coalesced into a single deferred automation update.
            this.enemySubscription = Battle.enemyPokemon.subscribe(enemy => this.trackDungeonDamage(enemy));
        }
        else this.dungeonProgress = null;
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
                App.game.statistics.totalPokemonDefeated, DungeonRunner.fighting, GymRunner.running,
                TemporaryBattleRunner.running, BattleFrontierRunner.started],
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

    static trackDungeonDamage(enemy)
    {
        if (App.game.gameState !== GameConstants.GameState.dungeon)
        {
            this.dungeonProgress = null;
            return;
        }
        const map = DungeonRunner.map;
        const floor = map?.playerPosition().floor ?? 0;
        const remaining = DungeonRunner.timeLeft() / DungeonRunner.timeBonus();
        const elapsed = GameConstants.DUNGEON_TIME + floor * GameConstants.DUNGEON_LADDER_BONUS - remaining;
        if (!this.dungeonProgress || this.dungeonProgress.map !== map || elapsed < this.dungeonProgress.elapsed - 1)
        {
            this.dungeonProgress = { map, completed: 0, start: null, initialDamage: 0 };
        }
        const progress = this.dungeonProgress;
        // The opening walk costs countdown time but tells us nothing about DPS.
        // When joining mid-fight, count only damage we actually observe.
        if (progress.start === null && enemy?.isAlive())
        {
            progress.start = elapsed;
            progress.initialDamage = enemy.maxHealth() - enemy.health();
        }
        progress.elapsed = elapsed;
        if (progress.enemy && progress.enemy !== enemy && !progress.enemy.isAlive())
            progress.completed += progress.enemy.maxHealth();
        progress.enemy = enemy;
    }

    static timeAtPace(timer, enemy, run, remaining)
    {
        const hp = enemy?.health() ?? 0;
        let damage = enemy ? enemy.maxHealth() - hp : 0;
        let elapsed;
        if (timer === DungeonRunner)
        {
            const progress = this.dungeonProgress;
            if (progress.start === null) return null;
            damage += progress.completed - progress.initialDamage;
            elapsed = progress.elapsed - progress.start;
            // A few clicks before the first party attack can understate damage.
            if (!progress.completed && elapsed < GameConstants.BATTLE_TICK && remaining > GameConstants.BATTLE_TICK) return null;
        }
        else
        {
            damage += run.defeatedHP;
            elapsed = GameConstants.GYM_TIME - remaining;
        }
        return run.timeAtPace(hp, damage, elapsed);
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
        const timer = dungeon ? DungeonRunner : gym ? GymRunner : temporary ? TemporaryBattleRunner : null;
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

        if (want("Time_Flute")) this.trackDungeonDamage(fighting ? enemy : null);

        if (catching) use("Token_collector");
        if (dungeon || (route && enemy && pokemonMap[enemy.name]?.heldItem)) use("Dowsing_machine");
        if (fighting)
        {
            if (want("Lucky_egg") && enemy.exp > 0 && game.party.caughtPokemon.some(p => p.level < game.badgeCase.maxLevel()))
                use("Lucky_egg");
            if ((enemy.reward.currency === GameConstants.Currency.money && enemy.reward.amount > 0)
                || (gym && GymBattle.gym.moneyReward > 0)) use("Lucky_incense");
            this.planDamage(enemy, frontier, needed, use, timer);
        }
        else if (dungeon && want("Time_Flute") && this.dungeonProgress.start !== null
            && DungeonRunner.map && !DungeonRunner.defeatedBoss())
        {
            // Exploration and pending catches also consume the countdown.
            this.planDamage(null, false, needed, use, timer);
        }

        this.keepTimedFlutes(timer, fighting ? enemy : null, needed);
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

    // Keep damage boosts through the fight and brief gaps between opponents.
    // Compare unboosted time so activating Time Flute cannot look like a restart.
    static keepTimedFlutes(timer, enemy, needed)
    {
        if (!timer)
        {
            this.timedRun = null;
            return;
        }
        const map = timer === DungeonRunner ? DungeonRunner.map : null;
        const remaining = timer.timeLeft() / timer.timeBonus();
        const restarted = map ? this.timedRun?.map !== map : remaining > (this.timedRun?.remaining ?? Infinity) + 1;
        if (this.timedRun?.timer !== timer || restarted)
        {
            this.timedRun = { timer, map, held: new Map() };
        }
        const run = this.timedRun;
        run.remaining = remaining;
        const now = App.game.statistics.secondsPlayed();
        // Temporary battles have no run pace estimate. Keep their original hold.
        const held = ["Yellow_Flute", "Black_Flute"];
        if (timer === TemporaryBattleRunner) held.push("Time_Flute");
        for (const name of held)
        {
            if (needed.has(name))
            {
                run.held.set(name, { enemy, lastNeeded: now });
                continue;
            }
            const previous = run.held.get(name);
            if (!previous) continue;
            if (enemy && previous.enemy === enemy) previous.lastNeeded = now;
            if (this.managed.has(name) && player.effectList[name]()
                && (name === "Time_Flute" || now - previous.lastNeeded < 2))
            {
                needed.add(name);
            }
            else run.held.delete(name);
        }
    }

    // Find the first party tick by which combined damage is lethal. The
    // clicks between that tick and the previous one may finish the fight first.
    static defeatTime(hp, click, attack, interval, nextAttack)
    {
        if (!attack) return click ? Math.ceil(hp / click) * interval : Infinity;
        const tick = GameConstants.BATTLE_TICK;
        let low = 0;
        let high = Math.ceil(hp / attack) - 1;
        if (!click) return nextAttack + high * tick;
        while (low < high)
        {
            const mid = Math.floor((low + high) / 2);
            const clicks = Math.floor((nextAttack + mid * tick) / interval);
            if ((mid + 1) * attack + clicks * click >= hp) high = mid;
            else low = mid + 1;
        }
        const partyTime = nextAttack + low * tick;
        const clickTime = Math.ceil((hp - low * attack) / click) * interval;
        return Math.min(partyTime, clickTime);
    }

    static planDamage(enemy, frontier, needed, use, timer)
    {
        const timed = timer && this.enabled.has("Time_Flute");
        if (!timed && !["xClick", "xAttack", "Black_Flute", "Yellow_Flute"].some(name => this.enabled.has(name))) return;

        const party = App.game.party;
        const hp = enemy?.health();
        const clicking = !frontier && Automation.Click.isFeatureActive();
        const interval = Math.max(50, Number(Automation.Utils.LocalStorage.getValue(Automation.Click.Settings.ClickInterval)) || 50);
        const state = App.game.gameState;
        const states = GameConstants.GameState;
        const battle = state === states.gym ? GymBattle : state === states.dungeon ? DungeonBattle
            : state === states.temporaryBattle ? TemporaryBattleBattle : Battle;
        const nextAttack = GameConstants.BATTLE_TICK - battle.counter;
        const click = clicking ? party.calculateClickAttack() : 0;
        const attack = frontier
            ? party.calculatePokemonAttack(enemy.type1, enemy.type2, true, GameConstants.Region.none, false, false, WeatherType.Clear)
            : party.calculatePokemonAttack(enemy?.type1, enemy?.type2);

        // Compare complete combinations before spending either item. A managed
        // flute can be removed, while manual effects stay in the base damage.
        const options = (damage, item, flute, round) =>
        {
            const managed = this.managed.has(flute) && player.effectList[flute]();
            const base = managed ? damage / ItemList[flute].getMultiplier() : damage;
            const choices = [{ damage: base }];
            if (!damage) return choices;
            if (this.enabled.has(item) && !App.game.challenges.list.disableBattleItems.active()
                && !player.effectList[item]() && player.itemList[item]() > 0)
            {
                choices.push({ damage: base * ItemList[item].multiplyBy, item });
            }
            if (this.enabled.has(flute) && (managed || (!player.effectList[flute]() && player.itemList[flute]() > 0
                && FluteEffectRunner.getLowestGem(flute) > 1)))
            {
                const bonus = ItemList[flute].getMultiplier();
                choices.push(...choices.map(choice => ({ ...choice, damage: choice.damage * bonus, flute })));
            }
            return choices.map(choice => ({ ...choice, damage: round(choice.damage) }));
        };
        const run = timer === GymRunner || timer === DungeonRunner ? new AutomationRunEstimate(timer, enemy) : null;
        const clicks = options(click, "xClick", "Black_Flute", Math.floor);
        const attacks = options(attack, "xAttack", "Yellow_Flute", Math.round);
        let best = null;
        let withoutFlutes = null;
        for (const c of clicks)
        {
            for (const a of attacks)
            {
                let time = enemy ? this.defeatTime(hp, c.damage, a.damage, interval, nextAttack)
                                 : 0;
                if (run)
                {
                    // Future enemies can have different types. Apply the same
                    // proposed boosts to each matchup, without stacking live ones.
                    let multiplier = a.item ? ItemList[a.item].multiplyBy : 1;
                    if (a.flute) multiplier *= ItemList[a.flute].getMultiplier();
                    if (this.managed.has("Yellow_Flute") && player.effectList.Yellow_Flute())
                        multiplier /= ItemList.Yellow_Flute.getMultiplier();
                    time = run.requiredTime(time, c.damage, multiplier, interval);
                }
                const items = [c.item, a.item].filter(Boolean);
                const flutes = [c.flute, a.flute].filter(Boolean);
                if (!flutes.length && (!withoutFlutes || time < withoutFlutes.time
                    || (time === withoutFlutes.time && items.length < withoutFlutes.items.length)))
                {
                    withoutFlutes = { time, items, flutes };
                }
                // Prefer battle items over flutes, then the fewest consumables.
                if (!best || time < best.time || (time === best.time && (flutes.length < best.flutes.length
                    || (flutes.length === best.flutes.length && items.length < best.items.length))))
                {
                    best = { time, items, flutes };
                }
            }
        }
        let extendAfterDamage = false;
        if (timed)
        {
            const remaining = timer.timeLeft() / timer.timeBonus();
            const extended = remaining * ItemList.Time_Flute.getMultiplier();
            const preferTime = Automation.Utils.LocalStorage.getValue(this.timePriorityKey) === "true";
            const active = this.flutes.filter(name => player.effectList[name]()
                && !(this.managed.has(name) && (name === "Yellow_Flute" || name === "Black_Flute")));
            const canUseTime = player.effectList.Time_Flute()
                || (player.itemList.Time_Flute() > 0 && this.canAddFlute("Time_Flute", active));
            const projected = run ? this.timeAtPace(timer, enemy, run, remaining) : best.time;
            // Require a small lead before switching off to avoid toggling at
            // the deadline. Compare against what would remain without the flute.
            const margin = this.managed.has("Time_Flute") && player.effectList.Time_Flute()
                ? Math.min(1000, remaining * 0.05) : 0;
            const behind = projected !== null && projected + margin >= remaining && remaining > 0;
            if (behind && preferTime && best.flutes.length && canUseTime && projected < extended)
            {
                // Replacing damage flutes must also release their hold from the previous opponent.
                this.timedRun?.held.delete("Yellow_Flute");
                this.timedRun?.held.delete("Black_Flute");
                best = withoutFlutes;
                needed.add("Time_Flute");
            }
            else if (behind && canUseTime)
            {
                if (preferTime) needed.add("Time_Flute");
                else extendAfterDamage = true;
            }
        }
        // Wait for an actual opponent before spending damage boosts.
        if (enemy)
        {
            for (const item of best.items) use(item);
            for (const flute of best.flutes) needed.add(flute);
        }
        if (extendAfterDamage) needed.add("Time_Flute");
    }
}
