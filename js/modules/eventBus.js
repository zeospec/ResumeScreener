/* ==========================================================================
   Resume Screener - Event Bus Module
   Pub/Sub pattern for inter-module communication
   ========================================================================== */

const EventBus = (function() {
    'use strict';

    const events = {};
    const onceEvents = new Set();

    // Subscribe to an event
    function on(eventName, callback) {
        if (typeof callback !== 'function') {
            return () => {};
        }

        if (!events[eventName]) {
            events[eventName] = [];
        }

        events[eventName].push(callback);

        // Return unsubscribe function
        return function unsubscribe() {
            off(eventName, callback);
        };
    }

    // Subscribe to an event only once
    function once(eventName, callback) {
        const wrappedCallback = function(data) {
            off(eventName, wrappedCallback);
            onceEvents.delete(wrappedCallback);
            callback(data);
        };

        onceEvents.add(wrappedCallback);
        return on(eventName, wrappedCallback);
    }

    // Unsubscribe from an event
    function off(eventName, callback) {
        if (!events[eventName]) {
            return;
        }

        if (callback) {
            events[eventName] = events[eventName].filter(cb => cb !== callback);
        } else {
            // Remove all listeners for this event
            delete events[eventName];
        }
    }

    // Emit an event
    function emit(eventName, data = null) {
        if (!events[eventName]) {
            return;
        }

        // Create a copy of the listeners array to avoid issues
        // if a listener removes itself during iteration
        const listeners = [...events[eventName]];

        listeners.forEach(callback => {
            try {
                callback(data);
            } catch (error) {
                // EventBus emit error
            }
        });
    }

    // Get list of all registered events
    function getEvents() {
        return Object.keys(events);
    }

    // Get listener count for an event
    function listenerCount(eventName) {
        return events[eventName]?.length || 0;
    }

    // Remove all event listeners
    function clear() {
        Object.keys(events).forEach(key => delete events[key]);
        onceEvents.clear();
    }

    // Debug: log all events and their listener counts
    function debug() {
        // Debug functionality removed for production
    }

    // Public API
    return {
        on,
        once,
        off,
        emit,
        getEvents,
        listenerCount,
        clear,
        debug
    };
})();

// Make EventBus available globally
window.EventBus = EventBus;
