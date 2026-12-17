function observable(initial)
{
    const listeners = new Set();
    function value(next)
    {
        if (arguments.length && next !== initial)
        {
            initial = next;
            for (const listener of [...listeners]) listener(next);
        }
        return initial;
    }
    value.subscribe = listener =>
    {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
    };
    value.listenerCount = () => listeners.size;
    return value;
}
