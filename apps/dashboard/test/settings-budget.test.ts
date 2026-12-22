import {expect,test} from "bun:test"
import {dollarAmount,monthlyFraction} from "../settings-controls.js"

test("only an explicitly empty amount clears a budget",()=>{
  expect(dollarAmount("  ")).toBeNull()
  expect(dollarAmount("0")).toBe(0)
  expect(dollarAmount(" 25.50 ")).toBe(25.5)
  expect(dollarAmount(".5")).toBe(0.5)
  for(const bad of ["abc","$15","20/day","10,000","-1","Infinity","1.234","NaN","1e3","0x11"])
    expect(dollarAmount(bad)).toBeUndefined()
})

test("monthly usage only compares against positive monthly limits",()=>{
  for(const period of ["day","week","project","total"]) expect(monthlyFraction({spent_usd:12,budget:{usd:10,period}})).toBeNull()
  expect(monthlyFraction({spent_usd:1,budget:{usd:0,period:"month"}})).toBeNull()
  expect(monthlyFraction({spent_usd:1,budget:null})).toBeNull()
  expect(monthlyFraction({spent_usd:2,budget:{usd:8,period:"month"}})).toBe(0.25)
})
