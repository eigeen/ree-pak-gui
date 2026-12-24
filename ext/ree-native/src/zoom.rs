//! The size of all the app draws. The engine has no zoom, but reckons every size, its popups' and fields' too, from the
//! DPI of its window: here that is the monitor's times the zoom.
use super::*;

/// The size of all the app draws.
#[module]
pub struct Zoom;

#[module]
impl Zoom {
    /// Draws the app at `percent` of its size; the window keeps its own.
    pub fn set(percent: u32, cx: &mut ModuleCx) {
        if system::scale(percent) {
            drop(cx.run_on_main_thread(system::refresh));
        }
    }
}

#[cfg(windows)]
mod system {
    use std::ffi::c_void;
    use std::sync::Once;
    use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering::Relaxed};

    use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
    use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
    use windows::Win32::System::Memory::{PAGE_PROTECTION_FLAGS, PAGE_READWRITE, VirtualProtect};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::WindowsAndMessaging::{EnumThreadWindows, GetClassNameW, GetWindowRect, SendMessageW, WM_DPICHANGED};
    use windows::core::{BOOL, PCSTR, s, w};

    static PERCENT: AtomicU32 = AtomicU32::new(100);
    /// The system's functions, in whose place the app calls those below.
    static WINDOW_DPI: AtomicUsize = AtomicUsize::new(0);
    static METRICS: AtomicUsize = AtomicUsize::new(0);

    /// Takes the zoom; `false` when it is the one there was.
    pub(super) fn scale(percent: u32) -> bool {
        if PERCENT.swap(percent, Relaxed) == percent {
            return false;
        }
        static REPLACED: Once = Once::new();
        REPLACED.call_once(|| {
            replace(s!("GetDpiForWindow"), &WINDOW_DPI, window_dpi as *const () as usize);
            replace(s!("GetSystemMetricsForDpi"), &METRICS, metrics as *const () as usize);
        });
        true
    }

    unsafe extern "system" fn window_dpi(window: HWND) -> u32 {
        // SAFETY: the address of the function of this type, stored before this one is called.
        let real: unsafe extern "system" fn(HWND) -> u32 = unsafe { std::mem::transmute(WINDOW_DPI.load(Relaxed)) };
        (unsafe { real(window) } * PERCENT.load(Relaxed) + 50) / 100
    }

    /// The parts of a window the system draws and measures keep their size.
    unsafe extern "system" fn metrics(index: i32, dpi: u32) -> i32 {
        // SAFETY: as in `window_dpi`.
        let real: unsafe extern "system" fn(i32, u32) -> i32 = unsafe { std::mem::transmute(METRICS.load(Relaxed)) };
        let percent = PERCENT.load(Relaxed);
        unsafe { real(index, (dpi * 100 + percent / 2) / percent) }
    }

    /// Has this program call `with` for `name` of user32, whose address goes to `real`: its import table holds the address.
    fn replace(name: PCSTR, real: &AtomicUsize, with: usize) {
        // SAFETY: the headers and the import table of the running program, as the loader left them; a slot is one aligned
        // word, written whole.
        unsafe {
            let Some(address) = GetModuleHandleW(w!("user32.dll")).ok().and_then(|user| GetProcAddress(user, name)) else { return };
            real.store(address as usize, Relaxed);
            let Ok(program) = GetModuleHandleW(None) else { return };
            let base = program.0 as *const u8;
            let headers = base.add(base.add(0x3c).cast::<u32>().read() as usize);
            // The 13th data directory of a 64-bit program: where its import addresses are.
            let table = headers.add(24 + 112 + 12 * 8).cast::<[u32; 2]>().read_unaligned();
            let slots = base.add(table[0] as usize).cast::<usize>().cast_mut();
            for slot in (0..table[1] as usize / size_of::<usize>()).map(|at| slots.add(at)) {
                if slot.read() != address as usize {
                    continue;
                }
                let mut before = PAGE_PROTECTION_FLAGS(0);
                if VirtualProtect(slot as *const c_void, size_of::<usize>(), PAGE_READWRITE, &mut before).is_ok() {
                    AtomicUsize::from_ptr(slot).store(with, Relaxed);
                    let _ = VirtualProtect(slot as *const c_void, size_of::<usize>(), before, &mut before);
                }
            }
        }
    }

    /// Tells the app's windows their DPI changed, as the system does; on their thread.
    pub(super) fn refresh() {
        unsafe extern "system" fn tell(window: HWND, _: LPARAM) -> BOOL {
            let (mut name, mut place) = ([0; 32], RECT::default());
            // SAFETY: calls on a window of this thread with local out values, the rectangle alive until they return.
            unsafe {
                let length = GetClassNameW(window, &mut name) as usize;
                if String::from_utf16_lossy(&name[..length]) == "NshWindow" && GetWindowRect(window, &mut place).is_ok() {
                    let dpi = GetDpiForWindow(window) as usize;
                    SendMessageW(window, WM_DPICHANGED, Some(WPARAM(dpi | dpi << 16)), Some(LPARAM(&raw const place as isize)));
                }
            }
            true.into()
        }
        // SAFETY: the callback is as the call asks.
        let _ = unsafe { EnumThreadWindows(GetCurrentThreadId(), Some(tell), LPARAM(0)) };
    }
}

#[cfg(not(windows))]
mod system {
    pub(super) fn scale(_percent: u32) -> bool {
        false
    }
    pub(super) fn refresh() {}
}
