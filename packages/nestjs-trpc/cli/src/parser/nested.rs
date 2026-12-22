//! Parses the `nested` option of `@Router`.
//!
//! Only inline object literals of `key: Class` and `key: { ... }` entries are
//! supported. Anything else fails with the span of the unsupported expression,
//! so generation never succeeds with a partial `AppRouter`.

use std::path::Path;

use swc_common::{Span, Spanned};
use swc_ecma_ast::{Expr, ObjectLit, Prop, PropOrSpread};

use super::router::property_key_name;
use crate::{ClassReference, NestedRoute};

/// A `nested` entry the CLI rejects, with the reason shown to the user.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NestedError {
    pub span: Span,
    pub reason: &'static str,
}

const NOT_INLINE: &str = "The CLI only reads an inline `nested` map of `key: Class` and \
    `key: { ... }` entries, so write the map inline.";
const INVALID_KEY: &str = "Keys cannot be empty or contain a dot.";
const EXTRA_KEY: &str = "A level with `procedures` takes only `procedures` and `nested`; \
    put child routes under `nested`.";

impl NestedError {
    fn not_inline(spanned: &impl Spanned) -> Self {
        Self {
            span: spanned.span(),
            reason: NOT_INLINE,
        }
    }
}

pub(super) type NestedResult<T> = Result<T, NestedError>;

/// Looks through `( ... )`, `as`, `as const` and `satisfies`, which don't change the value.
fn unwrap_expression(mut expression: &Expr) -> &Expr {
    loop {
        expression = match expression {
            Expr::Paren(inner) => &inner.expr,
            Expr::TsAs(inner) => &inner.expr,
            Expr::TsConstAssertion(inner) => &inner.expr,
            Expr::TsSatisfies(inner) => &inner.expr,
            _ => return expression,
        };
    }
}

/// Finds `name: value` in `object`. A shorthand `name` or a spread could also carry
/// the property, but the CLI cannot see through either, so both fail rather than
/// generating without it.
fn find_property<'a>(object: &'a ObjectLit, name: &str) -> NestedResult<Option<&'a Expr>> {
    for property_or_spread in &object.props {
        let property = match property_or_spread {
            PropOrSpread::Spread(spread) => return Err(NestedError::not_inline(spread)),
            PropOrSpread::Prop(property) => &**property,
        };
        match property {
            Prop::KeyValue(key_value)
                if property_key_name(&key_value.key).as_deref() == Some(name) =>
            {
                return Ok(Some(unwrap_expression(&key_value.value)));
            }
            Prop::Shorthand(identifier) if identifier.sym.as_ref() == name => {
                return Err(NestedError::not_inline(identifier));
            }
            _ => {}
        }
    }
    Ok(None)
}

/// Parses `name: { ... }` of `object`; a missing property is an empty map.
pub(super) fn parse_nested_property_of(
    object: &ObjectLit,
    name: &str,
    file_path: &Path,
) -> NestedResult<Vec<NestedRoute>> {
    match find_property(object, name)? {
        None => Ok(Vec::new()),
        Some(Expr::Object(nested)) => parse_nested_map(nested, file_path),
        Some(other) => Err(NestedError::not_inline(other)),
    }
}

fn parse_nested_map(object: &ObjectLit, file_path: &Path) -> NestedResult<Vec<NestedRoute>> {
    object
        .props
        .iter()
        .map(|property_or_spread| match property_or_spread {
            PropOrSpread::Prop(property) => parse_nested_entry(property, file_path),
            PropOrSpread::Spread(spread) => Err(NestedError::not_inline(spread)),
        })
        .collect()
}

fn parse_nested_entry(property: &Prop, file_path: &Path) -> NestedResult<NestedRoute> {
    match property {
        Prop::Shorthand(identifier) => Ok(NestedRoute {
            key: identifier.sym.to_string(),
            procedures: Some(class_reference(&identifier.sym, file_path)),
            children: Vec::new(),
        }),
        Prop::KeyValue(key_value) => {
            let key = property_key_name(&key_value.key)
                .ok_or_else(|| NestedError::not_inline(&key_value.key))?;
            if key.is_empty() || key.contains('.') {
                return Err(NestedError {
                    span: key_value.key.span(),
                    reason: INVALID_KEY,
                });
            }
            parse_nested_value(key, unwrap_expression(&key_value.value), file_path)
        }
        other => Err(NestedError::not_inline(other)),
    }
}

fn parse_nested_value(key: String, value: &Expr, file_path: &Path) -> NestedResult<NestedRoute> {
    match value {
        Expr::Ident(identifier) => Ok(NestedRoute {
            key,
            procedures: Some(class_reference(&identifier.sym, file_path)),
            children: Vec::new(),
        }),
        Expr::Object(object) => parse_nested_level(key, object, file_path),
        other => Err(NestedError::not_inline(other)),
    }
}

fn parse_nested_level(
    key: String,
    object: &ObjectLit,
    file_path: &Path,
) -> NestedResult<NestedRoute> {
    let Some(procedures) = find_property(object, "procedures")? else {
        return Ok(NestedRoute {
            key,
            procedures: None,
            children: parse_nested_map(object, file_path)?,
        });
    };
    let Expr::Ident(procedures) = procedures else {
        return Err(NestedError::not_inline(procedures));
    };
    let extra_key = object.props.iter().find(|property_or_spread| {
        let PropOrSpread::Prop(property) = property_or_spread else {
            return false;
        };
        let key = match &**property {
            Prop::KeyValue(key_value) => property_key_name(&key_value.key),
            Prop::Shorthand(identifier) => Some(identifier.sym.to_string()),
            _ => None,
        };
        !matches!(key.as_deref(), Some("procedures" | "nested"))
    });
    if let Some(extra_key) = extra_key {
        return Err(NestedError {
            span: extra_key.span(),
            reason: EXTRA_KEY,
        });
    }

    Ok(NestedRoute {
        key,
        procedures: Some(class_reference(&procedures.sym, file_path)),
        children: parse_nested_property_of(object, "nested", file_path)?,
    })
}

fn class_reference(class_name: &str, file_path: &Path) -> ClassReference {
    ClassReference {
        class_name: class_name.to_string(),
        file_path: file_path.to_path_buf(),
    }
}
