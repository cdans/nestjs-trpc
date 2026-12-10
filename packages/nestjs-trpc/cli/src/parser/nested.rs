//! Parses the `nested` option of `@Router`.

use std::path::Path;

use swc_ecma_ast::{Expr, ObjectLit, Prop};
use tracing::warn;

use super::router::{extract_property_box, property_key_name};
use crate::{ClassReference, NestedRoute};

fn find_property<'a>(object: &'a ObjectLit, name: &str) -> Option<&'a Expr> {
    object
        .props
        .iter()
        .filter_map(extract_property_box)
        .find_map(|property| {
            let Prop::KeyValue(key_value) = property else {
                return None;
            };
            (property_key_name(&key_value.key).as_deref() == Some(name))
                .then_some(&*key_value.value)
        })
}

pub(super) fn find_object_property<'a>(object: &'a ObjectLit, name: &str) -> Option<&'a ObjectLit> {
    if let Expr::Object(nested) = find_property(object, name)? {
        return Some(nested);
    }
    warn!("@Router {name} must be an object literal; ignoring it");
    None
}

pub(super) fn parse_nested_map(object: &ObjectLit, file_path: &Path) -> Vec<NestedRoute> {
    object
        .props
        .iter()
        .filter_map(|property_or_spread| {
            let route = extract_property_box(property_or_spread)
                .and_then(|property| parse_nested_property(property, file_path));
            if route.is_none() {
                warn!("Skipping a nested entry that is not `key: Class` or `key: {{ ... }}`");
            }
            route
        })
        .collect()
}

fn parse_nested_property(property: &Prop, file_path: &Path) -> Option<NestedRoute> {
    match property {
        Prop::Shorthand(identifier) => Some(NestedRoute {
            key: identifier.sym.to_string(),
            procedures: Some(class_reference(&identifier.sym, file_path)),
            children: Vec::new(),
        }),
        Prop::KeyValue(key_value) => {
            let key = property_key_name(&key_value.key)?;
            parse_nested_value(key, &key_value.value, file_path)
        }
        _ => None,
    }
}

fn parse_nested_value(key: String, value: &Expr, file_path: &Path) -> Option<NestedRoute> {
    match value {
        Expr::Ident(identifier) => Some(NestedRoute {
            key,
            procedures: Some(class_reference(&identifier.sym, file_path)),
            children: Vec::new(),
        }),
        Expr::Object(object) => Some(parse_nested_level(key, object, file_path)),
        _ => None,
    }
}

fn parse_nested_level(key: String, object: &ObjectLit, file_path: &Path) -> NestedRoute {
    let Some(Expr::Ident(procedures)) = find_property(object, "procedures") else {
        return NestedRoute {
            key,
            procedures: None,
            children: parse_nested_map(object, file_path),
        };
    };

    NestedRoute {
        key,
        procedures: Some(class_reference(&procedures.sym, file_path)),
        children: find_object_property(object, "nested")
            .map(|nested| parse_nested_map(nested, file_path))
            .unwrap_or_default(),
    }
}

fn class_reference(class_name: &str, file_path: &Path) -> ClassReference {
    ClassReference {
        class_name: class_name.to_string(),
        file_path: file_path.to_path_buf(),
    }
}
