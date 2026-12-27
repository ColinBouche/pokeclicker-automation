/**
 * @class The AutomationGemFarming class refills low gem balances, lowest first.
 */
class AutomationGemFarming
{
    static Settings = {
                          FeatureEnabled: "GemFarming-Enabled",
                          Lower: "GemFarming-Lower",
                          Upper: "GemFarming-Upper"
                      };

    /**
     * @brief Builds the Gems menu and restores the previous session state
     *
     * @param initStep: The current automation init step
     */
    static initialize(initStep)
    {
        if (initStep == Automation.InitSteps.BuildMenu)
        {
            Automation.Utils.LocalStorage.setDefaultValue(this.Settings.FeatureEnabled, false);
            Automation.Utils.LocalStorage.setDefaultValue(this.Settings.Lower, 0);
            Automation.Utils.LocalStorage.setDefaultValue(this.Settings.Upper, 10000);

            // Reserve the menu position without adding controls or a separator while locked.
            const container = document.createElement("div");
            Automation.Menu.AutomationButtonsDiv.appendChild(container);
            if (App.game.gems.canAccess())
            {
                this.__internal__buildMenu(container);
            }
            else
            {
                container.hidden = true;
                const watcher = AutomationTriggers.watch([], () =>
                    {
                        if (App.game.gems.canAccess())
                        {
                            watcher.dispose();
                            this.__internal__buildMenu(container);
                            container.hidden = false;
                            this.__internal__toggleGemFarming();
                        }
                    }, { everySeconds: 5 });
            }
        }
        else if ((initStep == Automation.InitSteps.Finalize) && App.game.gems.canAccess())
        {
            this.__internal__toggleGemFarming();
        }
    }

    /**
     * @brief Choose the next destination once the current fight has started.
     *        Any requested move waits for this fight to finish.
     */
    static onGymStarted()
    {
        if (this.__internal__scanSubscription !== null)
        {
            this.__internal__scan();
        }
    }

    static isActive()
    {
        return this.__internal__active;
    }

    /**
     * @brief Prevents a rematch while Gems is waiting to leave the gym
     */
    static canRepeatGym()
    {
        return this.__internal__moveSubscription === null;
    }

    /*********************************************************************\
    |***    Internal members, should never be used by other classes    ***|
    \*********************************************************************/

    static __internal__active = false;
    static __internal__needed = new Set();
    static __internal__scanSubscription = null;
    static __internal__lastPriority = null;
    static __internal__lastSearch = 0;
    static __internal__moveSubscription = null;
    static __internal__destination = null;
    static __internal__origin = null;
    static __internal__enemy = null;

    /**
     * @brief Builds the Gems button and its advanced settings panel
     */
    static __internal__buildMenu(container)
    {
        Automation.Menu.addSeparator(container);

        const tooltip = "Automatically farms gems when their balance\n"
                      + "falls below the configured threshold."
                      + Automation.Menu.TooltipSeparator
                      + "The gem type with the lowest balance takes priority.";
        const button = Automation.Menu.addAutomationButton("Gems", this.Settings.FeatureEnabled, tooltip, container);
        button.addEventListener("click", this.__internal__toggleGemFarming.bind(this), false);

        const panel = Automation.Menu.addSettingPanel(button.parentElement.parentElement);
        panel.style.textAlign = "right";
        const title = Automation.Menu.createTitleElement("Gems advanced settings");
        title.style.marginBottom = "10px";
        panel.appendChild(title);

        this.__internal__addThreshold(panel, "Start farming below", this.Settings.Lower);
        this.__internal__addThreshold(panel, "Stop farming at", this.Settings.Upper);
    }

    /**
     * @brief Adds a threshold input and validates it against the other threshold
     */
    static __internal__addThreshold(panel, label, key)
    {
        const tooltip = "These thresholds apply to all gem types."
                      + Automation.Menu.TooltipSeparator
                      + "To farm a specific gem type,\n"
                      + 'use the "Focus on" feature.';

        const row = document.createElement("div");
        row.style.display = "block";
        row.classList.add("hasAutomationTooltip");
        row.setAttribute("automation-tooltip-text", tooltip);
        row.textContent = label;
        panel.appendChild(row);

        const input = Automation.Menu.createTextInputElement(-1, "[0-9]");
        input.id = key;
        input.setAttribute("aria-label", label);
        input.style.margin = "0px 4px";
        input.style.textAlign = "left";
        input.innerText = Automation.Utils.LocalStorage.getValue(key);
        row.appendChild(input);

        const checkmark = Automation.Menu.createAnimatedCheckMarkElement();
        checkmark.style.paddingLeft = "3px";
        checkmark.style.position = "relative";
        checkmark.style.bottom = "3px";
        row.appendChild(checkmark);

        const storage = Automation.Utils.LocalStorage;
        const isValid = () =>
            {
                const value = Number(input.innerText);
                const lower = (key === this.Settings.Lower) ? value : Number(storage.getValue(this.Settings.Lower));
                const upper = (key === this.Settings.Upper) ? value : Number(storage.getValue(this.Settings.Upper));
                return /^\d+$/.test(input.innerText) && Number.isSafeInteger(value) && (lower < upper);
            };

        let saveTimeout = null;
        const save = () =>
            {
                if (saveTimeout === null)
                {
                    return;
                }
                clearTimeout(saveTimeout);
                saveTimeout = null;
                input.classList.remove("invalid");
                if (!isValid())
                {
                    input.innerText = storage.getValue(key);
                    Automation.Notifications.sendWarningNotif("Use whole numbers with 0 ≤ lower < upper.", "Gems");
                    return;
                }

                const value = Number(input.innerText);
                // Rebuild pending requests when the player lowers the start threshold.
                // Balance increases alone must still refill to the stop threshold.
                if ((key === this.Settings.Lower) && (value < Number(storage.getValue(key))))
                {
                    this.__internal__needed.clear();
                }
                storage.setValue(key, value);
                Automation.Menu.showCheckmark(checkmark);
                if (this.__internal__scanSubscription !== null)
                {
                    this.__internal__scan();
                }
            };

        input.oninput = function()
            {
                input.classList.toggle("invalid", !isValid());
                clearTimeout(saveTimeout);
                saveTimeout = setTimeout(save, 3000);
            };
        input.onblur = save;
    }

    /**
     * @brief Starts the balance checks or cancels pending refills
     */
    static __internal__toggleGemFarming()
    {
        this.__internal__scanSubscription?.dispose();
        this.__internal__lastPriority = null;
        if (Automation.Utils.LocalStorage.getValue(this.Settings.FeatureEnabled) === "true")
        {
            this.__internal__scanSubscription = AutomationTriggers.watch(App.game.gems.gemWallet, enemy =>
            {
                if ((App.game.gameState !== GameConstants.GameState.gym)
                    || (Automation.Utils.LocalStorage.getValue(Automation.Gym.Settings.FeatureEnabled) !== "true"))
                {
                    this.__internal__scan(enemy);
                }
            }, { everySeconds: 10, snapshot: () => Battle.enemyPokemon() });
            this.__internal__scan();
        }
        else
        {
            this.__internal__scanSubscription = null;
            this.__internal__needed.clear();
            this.__internal__requestMove(null);
        }
    }

    /**
     * @brief Keeps each refill pending until its upper threshold, even if another type takes priority
     */
    static __internal__scan(enemy = Battle.enemyPokemon())
    {
        if (!App.game.gems.canAccess())
        {
            return;
        }

        const lower = Number(Automation.Utils.LocalStorage.getValue(this.Settings.Lower));
        const upper = Number(Automation.Utils.LocalStorage.getValue(this.Settings.Upper));
        const counts = App.game.gems.gemWallet.map(balance => balance());

        counts.forEach((count, type) =>
        {
            if (count < lower)
            {
                this.__internal__needed.add(type);
            }
            else if (count >= upper)
            {
                this.__internal__needed.delete(type);
            }
        });

        // A single battle can change multiple balances. Only repeat the expensive
        // gym and route searches when priorities change or new areas may be available.
        const priority = [...this.__internal__needed].sort((a, b) => counts[a] - counts[b]);
        const key = priority.join(",");
        const seconds = App.game.statistics.secondsPlayed();
        if (key === this.__internal__lastPriority && seconds - this.__internal__lastSearch < 10)
        {
            return;
        }
        this.__internal__lastPriority = key;
        this.__internal__lastSearch = seconds;

        for (const type of priority)
        {
            const destination = Automation.Utils.Route.findBestGemLocation(type);
            if (destination)
            {
                this.__internal__requestMove(destination, enemy);
                return;
            }
        }
        this.__internal__requestMove(null, enemy);
    }

    /**
     * @brief Stops automatic repeats and waits for a safe time to change location
     *
     * @param destination: A gym or route, or null to finish farming
     */
    static __internal__requestMove(destination, enemy = Battle.enemyPokemon())
    {
        if (!this.__internal__active)
        {
            if (!destination)
            {
                return;
            }
            this.__internal__active = true;
            Automation.Focus.setPaused(true);
        }

        this.__internal__destination = destination;
        if (destination?.Town && Automation.Utils.Route.isPlayerInTown(destination.Town)
            && (Automation.Gym.GymSelectElem.value === destination.Name)
            && (Automation.Utils.LocalStorage.getValue(Automation.Gym.Settings.FeatureEnabled) === "true"))
        {
            // Later rewards can restore the current gym's priority before the fight ends.
            this.__internal__clearMoveSubscription();
            return;
        }

        // A later scan can change the target while the same fight is still running.
        if (this.__internal__moveSubscription !== null)
        {
            // No trip to undo yet. Give control back without waiting for a loss.
            if (!destination && !this.__internal__origin)
            {
                this.__internal__clearMoveSubscription();
                this.__internal__active = false;
                Automation.Focus.setPaused(false);
            }
            return;
        }

        if ((App.game.gameState === GameConstants.GameState.fighting)
            && (destination?.Route === player.route) && (destination?.Region === player.region))
        {
            return;
        }

        // Keep Auto Fight enabled until the destination is final.
        Automation.Menu.forceAutomationState(Automation.BattleFrontier.Settings.FeatureEnabled, false);
        if (Automation.Utils.LocalStorage.getValue(Automation.Dungeon.Settings.FeatureEnabled) === "true")
        {
            Automation.Dungeon.stopAfterThisRun();
        }

        this.__internal__enemy = (App.game.gameState === GameConstants.GameState.fighting) ? enemy : null;
        const leavingGym = App.game.gameState === GameConstants.GameState.gym;
        this.__internal__moveSubscription = AutomationTriggers.watch(
            [Battle.enemyPokemon, Battle.catching, App.game._gameState, BattleFrontierRunner.started],
            () =>
            {
                // A state change can be notified before the final reward in the
                // same tick. Recheck balances before committing to the trip.
                if (!leavingGym && this.__internal__scanSubscription) this.__internal__scan();
                if (this.__internal__moveSubscription) this.__internal__tryMove();
            });
        this.__internal__tryMove();
    }

    static __internal__clearMoveSubscription()
    {
        this.__internal__moveSubscription?.dispose();
        this.__internal__moveSubscription = null;
        this.__internal__enemy = null;
    }

    /**
     * @brief Moves to the latest destination once the current battle or instance has ended
     */
    static __internal__tryMove()
    {
        const states = GameConstants.GameState;
        if (App.game.gameState === states.battleFrontier)
        {
            if (BattleFrontierRunner.started())
            {
                return;
            }

            App.game.battleFrontier.leave();
        }
        else if (App.game.gameState === states.fighting)
        {
            // Route battles automatically replace the enemy after each defeat.
            if (Battle.catching() || (this.__internal__enemy && (Battle.enemyPokemon() === this.__internal__enemy)))
            {
                return;
            }
        }
        else if (App.game.gameState !== states.town)
        {
            return;
        }

        this.__internal__clearMoveSubscription();
        Automation.Menu.forceAutomationState(Automation.Gym.Settings.FeatureEnabled, false);
        Automation.Menu.forceAutomationState(Automation.Dungeon.Settings.FeatureEnabled, false);

        const destination = this.__internal__destination;
        if (!destination)
        {
            if (this.__internal__origin?.Route)
            {
                Automation.Utils.Route.moveToRoute(this.__internal__origin.Route, this.__internal__origin.Region);
            }
            else if (this.__internal__origin)
            {
                Automation.Utils.Route.moveToTown(this.__internal__origin.Town);
            }
            this.__internal__origin = null;
            this.__internal__active = false;
            Automation.Focus.setPaused(false);
            return;
        }

        this.__internal__origin ??= { Route: player.route, Region: player.region, Town: player.town.name };
        if (destination.Town)
        {
            Automation.Utils.Route.moveToTown(destination.Town);
            if (Automation.Utils.Route.isPlayerInTown(destination.Town))
            {
                Automation.Gym.startAutoFight(destination.Name);
            }
        }
        else
        {
            Automation.Utils.Route.moveToRoute(destination.Route, destination.Region);
        }
    }
}
