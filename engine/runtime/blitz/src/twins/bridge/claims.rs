//! Who owns an element's properties (H9): claims by the page or the app, conflicts, reasserting, and commands applied.

use super::*;

/// Who a property of an element belongs to (H9).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Owner {
    /// React set it (a style property, a class, an attribute or the element's text, through its ops)
    React,
    /// a system set it first (PageCommands)
    Bevy,
    /// the page itself: a twin's own components, `PageElement` (which element it is) and `ElementBox` (its box as laid
    /// out), on every page
    Page,
}

/// A write to a property its owner holds, from the other side (H9): `property` is its CSS name (`background-color`),
/// or a twin's own component's name (`PageElement`, `ElementBox`). The owner's value stays: a system's write to React's is
/// refused, and React's to Bevy's is put back before restyle. Logged as an error too.
#[derive(Message, Clone, Debug, PartialEq, Eq)]
pub struct PageConflict {
    pub twin: Entity,
    pub property: String,
    pub owner: Owner,
}

/// What systems own on React pages' elements, by twin.
#[derive(Resource, Default)]
pub struct Claims(HashMap<Entity, Claim>);

#[derive(Default, Debug)]
pub(crate) struct Claim {
    /// style properties, by the name the system gave
    pub(crate) style: BTreeMap<String, String>,
    /// the element's style block as the claims last left it: another means React's commit parsed the style attribute
    /// again (blitz-dom keeps a set property in the block, not the attribute), and the claims are set again
    pub(crate) block: usize,
}

/// The queued changes applied to their elements' documents; a change to a twin that's gone is dropped. On a React
/// page, what React's commit since did to Bevy's properties is put right first, then each change is checked against
/// React's.
pub(crate) fn apply_commands(mut docs: NonSendMut<Docs>, mut queue: ResMut<PageQueue>, mut claims: ResMut<Claims>, elements: Query<&PageElement>, rendered: Query<(), With<Rendered>>, mut conflicts: MessageWriter<PageConflict>) {
    let mut report = |twin: Entity, property: String, owner: Owner| {
        let by = if owner == Owner::React { "a system" } else { "React" };
        error!("raea-page: {by} wrote {property} on {twin}, which is {owner:?}'s; {owner:?}'s value stays (docs/blitz-bevy.feature B3 H9)");
        conflicts.write(PageConflict { twin, property, owner });
    };
    claims.0.retain(|twin, _| elements.contains(*twin));
    for (twin, claim) in claims.0.iter_mut() {
        let Ok(el) = elements.get(*twin) else { continue };
        let Some(doc) = docs.0.get_mut(&el.page) else { continue };
        for property in reassert(doc, el.node, claim) {
            report(*twin, property, Owner::Bevy);
        }
    }
    for (twin, property, value) in queue.0.drain(..) {
        let Ok(el) = elements.get(twin) else { continue };
        let Some(doc) = docs.0.get_mut(&el.page) else { continue };
        if !rendered.contains(el.page) {
            doc.mutate().set_style_property(el.node, &property, &value);
            continue;
        }
        if let Err(property) = claim(doc, el.node, claims.0.entry(twin).or_default(), property, value) {
            report(twin, property, Owner::React);
        }
    }
}

/// Style property `p` set to `v` on a React page's element, as a claim: refused (its name) where React set it.
pub(crate) fn claim(doc: &mut BaseDocument, node: NodeId, claim: &mut Claim, p: String, v: String) -> Result<(), String> {
    let Some(n) = doc.get_node(node) else { return Ok(()) };
    if style_names(n.attr(blitz_dom::LocalName::from("style"))).iter().any(|r| overlaps(r, &p)) {
        return Err(p);
    }
    doc.mutate().set_style_property(node, &p, &v);
    claim.style.insert(p, v);
    claim.block = block(doc, node);
    Ok(())
}

/// A system's claims on `node` set again where React's commit undid them; the properties React wrote that were Bevy's.
pub(crate) fn reassert(doc: &mut BaseDocument, node: NodeId, claim: &mut Claim) -> Vec<String> {
    let Some(n) = doc.get_node(node) else { return vec![] };
    let mut wrote = vec![];
    if !claim.style.is_empty() && block(doc, node) != claim.block {
        let react = style_names(n.attr(blitz_dom::LocalName::from("style")));
        for (p, v) in &claim.style {
            if react.iter().any(|r| overlaps(r, p)) {
                wrote.push(p.clone());
            }
            doc.mutate().set_style_property(node, p, v);
        }
        claim.block = block(doc, node);
    }
    wrote
}

/// The element's style block, as an address (blitz-dom makes a new one when the style attribute is parsed).
pub(crate) fn block(doc: &BaseDocument, node: NodeId) -> usize {
    doc.get_node(node).and_then(|n| n.element_data()).and_then(|e| e.style_attribute.as_ref()).map(|b| &**b as *const _ as usize).unwrap_or(0)
}

/// The property names a style attribute sets (React's: ops.rs's style_css writes `name: value;`).
pub(crate) fn style_names(style: Option<&str>) -> Vec<String> {
    style.unwrap_or("").split(';').filter_map(|d| d.split_once(':')).map(|(k, _)| k.trim().to_ascii_lowercase()).filter(|k| !k.is_empty()).collect()
}

/// Whether two CSS properties set any of the same longhands (`background` and `background-color` do).
pub(crate) fn overlaps(a: &str, b: &str) -> bool {
    fn longhands(name: &str) -> Vec<style::properties::LonghandId> {
        match style::properties::PropertyId::parse_enabled_for_all_content(name) {
            Ok(style::properties::PropertyId::NonCustom(id)) => {
                let id = id.unaliased();
                id.as_longhand().map(|l| vec![l]).or_else(|| id.as_shorthand().map(|s| s.longhands().collect())).unwrap_or_default()
            }
            _ => vec![],
        }
    }
    if a.eq_ignore_ascii_case(b) {
        return true;
    }
    let la = longhands(a);
    longhands(b).iter().any(|l| la.contains(l))
}
