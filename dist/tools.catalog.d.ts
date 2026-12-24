export declare const TOOL_CATALOG: readonly [{
    readonly name: "get_health_summary";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {};
    };
}, {
    readonly name: "get_activities";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly start_date: {
                type: string;
                description: string;
            };
            readonly end_date: {
                type: string;
                description: string;
            };
            readonly activity_type: {
                readonly type: "string";
                readonly description: "A whole sport ('running', 'cycling', 'walking', 'hiking', 'swimming', 'skiing', 'climbing') or one kind of it ('trail_running', 'virtual_ride', 'strength_training'). 'cycling' covers every kind of ride: road, gravel, mountain and virtual.";
            };
        };
    };
}, {
    readonly name: "get_training_load";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly end_date: {
                readonly type: "string";
                readonly description: "Last day to include (YYYY-MM-DD). Defaults to today. To look at a taper, use the day before the race.";
            };
            readonly weeks: {
                readonly type: "integer";
                readonly minimum: 4;
                readonly maximum: 52;
                readonly description: "How many weeks to show, counting back from end_date. Defaults to 12.";
            };
        };
    };
}, {
    readonly name: "get_hrv";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            start_date: {
                type: string;
                description: string;
            };
            end_date: {
                type: string;
                description: string;
            };
        };
    };
}, {
    readonly name: "get_sleep";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            start_date: {
                type: string;
                description: string;
            };
            end_date: {
                type: string;
                description: string;
            };
        };
    };
}, {
    readonly name: "get_vo2max";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly start_date: {
                type: string;
                description: string;
            };
            readonly end_date: {
                type: string;
                description: string;
            };
            readonly sport: {
                readonly type: "string";
                readonly enum: readonly ["running", "cycling"];
                readonly description: "Leave out for both.";
            };
        };
    };
}, {
    readonly name: "get_heart_rate_zones";
    readonly description: string;
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {};
    };
}];
