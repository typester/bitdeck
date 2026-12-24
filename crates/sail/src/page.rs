//! What the page's worker calls.
#![allow(clippy::missing_safety_doc)]

use std::cell::RefCell;

use crate::wind::LAYERS;
use crate::{Boat, Sea, Ways};

#[derive(Default)]
struct State {
    room: Vec<u8>,
    sea: Option<Sea>,
    /// The moment the wind is of.
    time_ms: u64,
    boat: Option<Boat>,
    /// The same boat with no wind at all, for the shortest way.
    calm: Option<Boat>,
    ways: Option<Ways>,
    /// As for the shortest way, to tell what the wind saves.
    short: Option<Ways>,
    out: Vec<f64>,
}

thread_local!(static STATE: RefCell<State> = RefCell::new(State::default()));

/// Room for what is handed in: the chart's cells, two bits each, row by row from the south.
#[unsafe(no_mangle)]
pub extern "C" fn room(len: usize) -> *mut u8 {
    STATE.with_borrow_mut(|s| {
        s.room = vec![0; len];
        s.room.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn chart(cols: i32, rows: i32, col0: i32, row0: i32) {
    STATE.with_borrow_mut(|s| s.sea = Some(Sea::new(cols, rows, (col0, row0), &std::mem::take(&mut s.room), &LAYERS)));
}

/// The wind of a moment, in milliseconds since 1970: wanted before any way, and again once hours have passed.
#[unsafe(no_mangle)]
pub extern "C" fn blow(time_ms: f64) {
    STATE.with_borrow_mut(|s| {
        s.time_ms = time_ms as u64;
        s.sea.as_mut().unwrap().blow(s.time_ms);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn boat(ocean: f64, open: f64, wind: f64, level: f64, boost: f64) {
    STATE.with_borrow_mut(|s| {
        let sea = s.sea.as_ref().unwrap();
        s.boat = Some(sea.boat(ocean, open, wind, level, boost));
        s.calm = Some(sea.boat(ocean, ocean, 0.0, level, boost));
    });
}

/// Works out the way to a place from everywhere. Tiles from it to the sea; less than 0 when there is none near.
#[unsafe(no_mangle)]
pub extern "C" fn head_for(e: f64, n: f64, by_wind: i32) -> f64 {
    STATE.with_borrow_mut(|s| {
        let (sea, by) = (s.sea.as_ref().unwrap(), if by_wind == 1 { &s.boat } else { &s.calm });
        let ways = sea.ways_to(by.as_ref().unwrap(), (e, n));
        let landing = ways.as_ref().map_or(-1.0, |w| w.landing);
        *(if by_wind == 1 { &mut s.ways } else { &mut s.short }) = ways;
        landing
    })
}

/// The way from a place: how many points it has, the first where it puts to sea. `out` has each one's east, north,
/// seconds from the one before and tiles from it. `by_wind` 0 for the shortest, in the seconds it takes in the wind.
#[unsafe(no_mangle)]
pub extern "C" fn way(e: f64, n: f64, turn: f64, by_wind: i32) -> i32 {
    STATE.with_borrow_mut(|s| {
        let (Some(sea), Some(boat), Some(calm)) = (&s.sea, &s.boat, &s.calm) else { return 0 };
        let (ways, by) = if by_wind == 1 { (&s.ways, boat) } else { (&s.short, calm) };
        let Some(ways) = ways else { return 0 };
        s.out = sea.way(ways, by, boat, (e, n), turn).iter().flat_map(|t| [t.e, t.n, t.seconds, t.tiles]).collect();
        (s.out.len() / 4) as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn out() -> *const f64 {
    STATE.with_borrow(|s| s.out.as_ptr())
}

/// Seconds from one place straight to another; infinite where land lies between.
#[unsafe(no_mangle)]
pub extern "C" fn straight(e: f64, n: f64, to_e: f64, to_n: f64) -> f64 {
    STATE.with_borrow(|s| {
        let (Some(sea), Some(boat)) = (&s.sea, &s.boat) else { return 0.0 };
        let leg = sea.straight(boat, (e, n), (to_e, to_n));
        if leg.cost.is_infinite() { f64::INFINITY } else { leg.seconds }
    })
}

/// Where the wind blows to at a place, its gusts aside: degrees from east toward north.
#[unsafe(no_mangle)]
pub extern "C" fn wind(e: f64, n: f64) -> f64 {
    STATE.with_borrow(|s| s.sea.as_ref().map_or(0.0, |sea| sea.wind((e, n), s.time_ms)))
}

/// What water a place is on: 0 none, 1 ocean, 2 open ocean.
#[unsafe(no_mangle)]
pub extern "C" fn water(e: f64, n: f64) -> i32 {
    STATE.with_borrow(|s| s.sea.as_ref().map_or(0, |sea| i32::from(sea.water((e, n)))))
}
