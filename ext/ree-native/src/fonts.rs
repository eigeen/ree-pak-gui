//! The fonts installed, from DirectWrite as the engine finds them: text can be set in every family named here.
use super::*;

/// A family of fonts.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct FontFamily {
    /// Its English name, which finds it whatever the system's language.
    pub family: String,
    /// Its name in the language asked for.
    pub name: String,
    pub is_monospace: bool,
    pub has_chinese: bool,
    /// Its letters are pictures: its own name cannot be read in it.
    pub is_symbol: bool,
}

/// The fonts installed on the computer.
#[module]
pub struct Fonts;

#[module]
impl Fonts {
    /// The families installed, by name, named in `locale` (`zh-cn`) where they have such a name.
    pub async fn installed(locale: String) -> Result<Vec<FontFamily>, String> {
        blocking(move || {
            let mut families = system::families(&locale)?;
            families.sort_by_cached_key(|one| one.name.to_lowercase());
            Ok(families)
        })
        .await
        .map_err(|error| error.to_string())?
    }
}

/// The props of [`AppFonts`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct AppFontsProps {
    /// Of all text that names no other.
    pub sans: Prop<String>,
    /// Of `font-mono` text and of the editor.
    pub mono: Prop<String>,
    /// How many times larger the theme's sizes of text (`text-*`) are.
    pub scale: Prop<f32>,
}

/// Draws the app in these fonts at this size, each font a list as `fontFamily` takes. The engine's `setTheme` keeps only the first family
/// of a list.
#[component]
pub fn AppFonts(props: AppFontsProps) -> impl IntoElement {
    let theme = untracked(tokens);
    let sizes: Vec<_> = theme.numbers().filter(|(name, _)| name.starts_with("text-")).map(|(name, size)| (name.to_owned(), size)).collect();
    effect(move || {
        let (sans, mono, scale) = (props.sans.get(), props.mono.get(), props.scale.get());
        let mut fonts = (*untracked(tokens)).clone();
        fonts.set_font("font-sans", sans);
        fonts.set_font("font-mono", mono);
        for (name, size) in &sizes {
            fonts.set_number(name, size * scale);
        }
        set_tokens(fonts);
    });
    view().hidden()
}

#[cfg(windows)]
mod system {
    use windows::Win32::Graphics::DirectWrite::*;
    use windows::core::{BOOL, HSTRING, Interface, Result};

    use super::FontFamily;

    pub(super) fn families(locale: &str) -> std::result::Result<Vec<FontFamily>, String> {
        read(locale).map_err(|error| error.to_string())
    }

    fn read(locale: &str) -> Result<Vec<FontFamily>> {
        // SAFETY: COM calls on live objects with local out values.
        unsafe {
            let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
            let mut collection = None;
            factory.GetSystemFontCollection(&mut collection, true)?;
            let Some(collection) = collection else { return Ok(Vec::new()) };
            let count = collection.GetFontFamilyCount();
            // One broken font leaves the others.
            Ok((0..count).filter_map(|at| family(&collection.GetFontFamily(at).ok()?, locale).ok()).collect())
        }
    }

    fn family(family: &IDWriteFontFamily, locale: &str) -> Result<FontFamily> {
        // SAFETY: as in `read`.
        unsafe {
            let names = family.GetFamilyNames()?;
            let font = family.GetFirstMatchingFont(DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL)?;
            Ok(FontFamily {
                family: name(&names, "en-us")?,
                name: name(&names, locale)?,
                is_monospace: font.cast::<IDWriteFont1>()?.IsMonospacedFont().as_bool(),
                has_chinese: font.HasCharacter('\u{7684}' as u32)?.as_bool(),
                is_symbol: font.IsSymbolFont().as_bool(),
            })
        }
    }

    /// The name in `locale`, else the first there is.
    fn name(names: &IDWriteLocalizedStrings, locale: &str) -> Result<String> {
        let (mut index, mut exists) = (0, BOOL(0));
        // SAFETY: as in `read`; the buffer has room for the closing zero.
        unsafe {
            names.FindLocaleName(&HSTRING::from(locale), &mut index, &mut exists)?;
            let index = if exists.as_bool() { index } else { 0 };
            let length = names.GetStringLength(index)? as usize;
            let mut text = vec![0; length + 1];
            names.GetString(index, &mut text)?;
            Ok(String::from_utf16_lossy(&text[..length]))
        }
    }
}

#[cfg(not(windows))]
mod system {
    pub(super) fn families(_locale: &str) -> Result<Vec<super::FontFamily>, String> {
        Err("Fonts are listed on Windows only".into())
    }
}
