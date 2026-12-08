use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Result};

use crate::parser::imports::declarations::find_declaration_in_file;
use crate::{
    build_imports_map, DeclarationType, ParsedFile, RouterMetadata, RouterReference, TsParser,
};

/// Resolves the class names in a router's `children` to the files that declare them.
/// Resolving by class identity rather than alias keeps `controlling` and
/// `admin.controlling` apart when both routers use the alias `controlling`.
pub fn resolve_child_references(
    parent_name: &str,
    child_names: &[String],
    parsed_file: &ParsedFile,
    typescript_parser: &TsParser,
    base_directory: &Path,
) -> Result<Vec<RouterReference>> {
    if child_names.is_empty() {
        return Ok(Vec::new());
    }

    let imports_map = build_imports_map(typescript_parser, parsed_file, base_directory)?;

    child_names
        .iter()
        .map(|child_name| {
            if is_class_declared_in_file(parsed_file, child_name) {
                return Ok(RouterReference {
                    class_name: child_name.clone(),
                    file_path: parsed_file.file_path.clone(),
                });
            }

            let Some(resolved) = imports_map.get(child_name) else {
                bail!(
                    "Router {parent_name} lists {child_name} in children, but {child_name} \
                    is neither declared in {} nor imported from a relative path with a named import.",
                    parsed_file.file_path.display()
                );
            };

            Ok(RouterReference {
                class_name: resolved.name.clone(),
                file_path: resolved.source_file.clone(),
            })
        })
        .collect()
}

fn is_class_declared_in_file(parsed_file: &ParsedFile, class_name: &str) -> bool {
    find_declaration_in_file(parsed_file, class_name)
        .is_some_and(|declaration| declaration.declaration_type == DeclarationType::Class)
}

/// Points every child reference at its router's scanned file path and rejects
/// the trees the runtime would also reject at startup.
pub fn link_router_children(routers: &mut [RouterMetadata]) -> Result<()> {
    let child_indices_by_parent = find_child_indices(routers)?;
    let parent_by_child = find_single_parents(routers, &child_indices_by_parent)?;
    reject_cycles(routers, &parent_by_child)?;

    let file_paths: Vec<PathBuf> = routers
        .iter()
        .map(|router| router.file_path.clone())
        .collect();
    for (router, child_indices) in routers.iter_mut().zip(&child_indices_by_parent) {
        for (child, &child_index) in router.children.iter_mut().zip(child_indices) {
            child.file_path.clone_from(&file_paths[child_index]);
        }
    }

    Ok(())
}

fn find_child_indices(routers: &[RouterMetadata]) -> Result<Vec<Vec<usize>>> {
    let canonical_paths: Vec<PathBuf> = routers
        .iter()
        .map(|router| canonical_path(&router.file_path))
        .collect();

    routers
        .iter()
        .map(|parent| resolve_child_indices(parent, routers, &canonical_paths))
        .collect()
}

fn resolve_child_indices(
    parent: &RouterMetadata,
    routers: &[RouterMetadata],
    canonical_paths: &[PathBuf],
) -> Result<Vec<usize>> {
    parent
        .children
        .iter()
        .map(|child| {
            find_router_index(routers, canonical_paths, child).ok_or_else(|| {
                anyhow!(
                    "Router {} lists {} in children, but {} in {} is not a @Router class \
                    matched by the router pattern.",
                    parent.name,
                    child.class_name,
                    child.class_name,
                    child.file_path.display()
                )
            })
        })
        .collect()
}

fn find_router_index(
    routers: &[RouterMetadata],
    canonical_paths: &[PathBuf],
    child: &RouterReference,
) -> Option<usize> {
    let child_key = (child.class_name.as_str(), canonical_path(&child.file_path));

    routers
        .iter()
        .zip(canonical_paths)
        .position(|(candidate, path)| (candidate.name.as_str(), path.clone()) == child_key)
}

fn find_single_parents(
    routers: &[RouterMetadata],
    child_indices_by_parent: &[Vec<usize>],
) -> Result<Vec<Option<usize>>> {
    let mut parent_by_child: Vec<Option<usize>> = vec![None; routers.len()];
    let parent_child_pairs =
        child_indices_by_parent
            .iter()
            .enumerate()
            .flat_map(|(parent_index, child_indices)| {
                child_indices
                    .iter()
                    .map(move |&child_index| (parent_index, child_index))
            });

    for (parent_index, child_index) in parent_child_pairs {
        if let Some(other_parent_index) = parent_by_child[child_index].replace(parent_index) {
            bail!(
                "Router {} is listed in children of both {} and {}. \
                A router can have only one parent.",
                routers[child_index].name,
                routers[other_parent_index].name,
                routers[parent_index].name
            );
        }
    }

    Ok(parent_by_child)
}

fn reject_cycles(routers: &[RouterMetadata], parent_by_child: &[Option<usize>]) -> Result<()> {
    let nested_router = routers
        .iter()
        .enumerate()
        .find(|(index, _)| is_own_ancestor(*index, parent_by_child));

    if let Some((_, router)) = nested_router {
        bail!(
            "Router {} is nested inside itself through children.",
            router.name
        );
    }

    Ok(())
}

fn is_own_ancestor(router_index: usize, parent_by_child: &[Option<usize>]) -> bool {
    std::iter::successors(parent_by_child[router_index], |&index| {
        parent_by_child[index]
    })
    .take(parent_by_child.len())
    .any(|ancestor_index| ancestor_index == router_index)
}

fn canonical_path(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}
