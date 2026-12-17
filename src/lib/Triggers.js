/**
 * Subscribe to Knockout changes without running automation in the middle of
 * a game update. A defeat, its rewards and enemy replacement can all happen
 * on the same stack. Read the resulting state once, after the stack returns.
 */
class AutomationTriggers
{
    static watch(sources, run, { initial = false, minDelay = 0, everySeconds = 0, snapshot = null } = {})
    {
        let pending = null;
        let nextRun = 0;
        let disposed = false;
        const schedule = () =>
        {
            if (disposed || pending !== null) return;

            // Preserve the opponent at notification time if a reward can
            // replace it before the deferred callback runs.
            const before = snapshot?.();
            pending = setTimeout(() =>
            {
                try
                {
                    // Keep pending set during run so our own writes don't retrigger it.
                    run(before);
                }
                finally
                {
                    nextRun = Date.now() + minDelay;
                    pending = null;
                }
            }, Math.max(0, nextRun - Date.now()));
        };

        const subscriptions = [...new Set(sources)].map(source => source.subscribe(schedule));
        // Some requirements also depend on time, DOM state or local settings.
        if (everySeconds)
        {
            const clock = App.game.statistics.secondsPlayed;
            let last = clock();
            subscriptions.push(clock.subscribe(seconds =>
            {
                if (seconds - last >= everySeconds)
                {
                    last = seconds;
                    schedule();
                }
            }));
        }
        if (initial) schedule();

        return {
            dispose()
            {
                if (disposed) return;
                disposed = true;
                clearTimeout(pending);
                subscriptions.forEach(subscription => subscription.dispose());
            }
        };
    }

    // A click or a Safari step can be needed repeatedly without a state
    // change. Only run the action timer while its game condition holds.
    static repeatWhile(condition, run, interval)
    {
        const active = ko.pureComputed(condition);
        let timer = null;
        const update = enabled =>
        {
            clearInterval(timer);
            timer = enabled ? setInterval(run, interval) : null;
        };
        const subscription = active.subscribe(update);
        update(active());
        return {
            dispose()
            {
                subscription.dispose();
                active.dispose();
                clearInterval(timer);
            }
        };
    }

    static onProgress(run, everySeconds)
    {
        const stats = App.game.statistics;
        return this.watch([stats.totalPokemonDefeated, stats.totalPokemonCaptured, stats.totalPokemonHatched],
                          run, { everySeconds, minDelay: 1000 });
    }

    static onLocation(run)
    {
        return this.watch([App.game._gameState, player._town, player._route, player._region],
                          run, { initial: true, everySeconds: 1 });
    }
}
