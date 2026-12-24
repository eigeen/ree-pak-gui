//! What a game's plain numbers are of, and the messages that name them: neither is in its types. Those of Dragon's Dogma 2
//! follow the definitions of REE Content Editor (https://github.com/kagenocookie/REE-Content-Editor, `configs/dd2`, MIT).
use std::collections::HashMap;

use serde::Deserialize;

/// What is known of one game.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Ids {
    /// By a field's name, alone or after the type it is in, the enum its numbers are of as well. The type whose objects
    /// they are of stands for one where there is none.
    fields: HashMap<String, String>,
    names: HashMap<String, IdNames>,
}

/// The messages that say what numbers of a kind stand for.
#[derive(Debug, Clone, Deserialize)]
pub struct IdNames {
    /// Paths without the platform's folder and the version.
    pub files: Vec<String>,
    /// What a message is called, with `{id}` or `{name}` for the number or its name in the enum.
    message: String,
}

impl Ids {
    /// `game` goes by the key of its file list.
    pub fn of_game(game: &str) -> Self {
        let mut games: HashMap<String, Self> = serde_json::from_str(include_str!("ids.json")).expect("ids.json is ours");
        games.remove(game).unwrap_or_default()
    }

    /// What the numbers in a field are of that is of no enum by its type.
    pub fn of(&self, type_name: &str, field: &str) -> Option<&str> {
        if self.fields.is_empty() {
            return None;
        }
        self.fields.get(field).or_else(|| self.fields.get(&format!("{type_name}.{field}"))).map(|of| &**of)
    }

    pub fn names(&self, of: &str) -> Option<&IdNames> {
        self.names.get(of)
    }
}

impl IdNames {
    /// What the message for the number `id` is called; `name` is that of the number in its enum.
    pub fn message(&self, id: i64, name: Option<&str>) -> Option<String> {
        if self.message.contains("{name}") { Some(self.message.replace("{name}", name?)) } else { Some(self.message.replace("{id}", &id.to_string())) }
    }
}
